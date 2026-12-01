import type {
  CompatibilityLevel,
  ContentMix,
  ContentType,
  EraPreference,
  GenrePreferenceMode,
  Level3,
  PopularityPreference,
  TasteDimension,
} from '@cinematch/database';

export interface EngineWeightEntry {
  dimension: TasteDimension;
  refKey: string;
  label: string;
  effectiveWeight: number;
}

export interface EngineCandidate {
  id: number;
  type: ContentType;
  title: string;
  releaseYear: number | null;
  originCountries: string[];
  originalLanguage: string | null;
  tmdbRating: number | null;
  tmdbVoteCount: number | null;
  tmdbPopularity: number | null;
  imdbRating: number | null;
  metascore: number | null;
  rottenTomatoes: number | null;
  effectiveBrAge: number | null;
  genreIds: number[];
  genreNames: Map<number, string>;
  personIds: number[];
  personNames: Map<number, string>;
  franchiseIds: number[];
  franchiseNames: Map<number, string>;
  keywordIds: number[];
  keywordNames: Map<number, string>;
  inWishlist: boolean;
  abandonedSeries?: boolean;
}

export interface EngineSettings {
  smartEnabled: boolean;
  personalizationLevel: Level3;
  contentMix: ContentMix;
  boldness: Level3;
  moviePopularity: PopularityPreference;
  seriesPopularity: PopularityPreference;
  eraPreference: EraPreference;
  externalRatingInfluence: Level3;
  externalRatingSources: string[];
  minExternalRating: number | null;
  maxCertificationMovie: number | null;
  maxCertificationSeries: number | null;
  preferredCountries: string[];
  preferredLanguages: string[];
}

export interface EngineGenrePreference {
  genreId: number;
  mode: GenrePreferenceMode;
}

export interface RecommendationFactorDetail {
  dimension: string;
  label: string;
  impact: number;
  reason: string;
}

export interface RecommendationFactors {
  simple: string;
  detailed: RecommendationFactorDetail[];
}

export interface RecommendationFlags {
  inWishlist?: boolean;
  isAbandonedSeries?: boolean;
  lowVoteCount?: boolean;
  belowMinExternalRating?: boolean;
}

export interface ScoredRecommendation {
  contentId: number;
  section: string;
  rank: number;
  score: number;
  level: CompatibilityLevel;
  factors: RecommendationFactors;
  flags: RecommendationFlags;
}

export const SECTION_TITLES: Record<string, string> = {
  BEST_MATCH: 'Melhores combinações para você',
  BECAUSE_YOU_LIKED: 'Porque você curtiu títulos parecidos',
  EXPLORE_GENRES: 'Para explorar novos gêneros',
  HIDDEN_GEMS: 'Joias escondidas',
};

function level3Multiplier(level: Level3): number {
  if (level === 'LOW') return 0.5;
  if (level === 'HIGH') return 1.5;
  return 1.0;
}

export function computeCompatibilityLevel(score: number): CompatibilityLevel {
  if (score >= 75) return 'HIGH';
  if (score >= 45) return 'MEDIUM';
  return 'LOW';
}

export function computeExternalRatingAverage(
  candidate: Pick<
    EngineCandidate,
    'tmdbRating' | 'imdbRating' | 'metascore' | 'rottenTomatoes'
  >,
  sources: string[],
): number | null {
  const normalizedSources = sources.map((s) => s.toLowerCase());
  const useAll = normalizedSources.length === 0;
  const values: number[] = [];

  if ((useAll || normalizedSources.includes('tmdb')) && typeof candidate.tmdbRating === 'number') {
    values.push(candidate.tmdbRating);
  }
  if ((useAll || normalizedSources.includes('imdb')) && typeof candidate.imdbRating === 'number') {
    values.push(candidate.imdbRating);
  }
  if ((useAll || normalizedSources.includes('metascore')) && typeof candidate.metascore === 'number') {
    values.push(candidate.metascore / 10);
  }
  if (
    (useAll || normalizedSources.includes('rt') || normalizedSources.includes('rottentomatoes')) &&
    typeof candidate.rottenTomatoes === 'number'
  ) {
    values.push(candidate.rottenTomatoes / 10);
  }

  if (values.length === 0) {
    if (typeof candidate.tmdbRating === 'number') return candidate.tmdbRating;
    if (typeof candidate.imdbRating === 'number') return candidate.imdbRating;
    return null;
  }

  return Number((values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(2));
}

export function isCandidateAllowedByBrAgeCap(
  type: ContentType,
  effectiveBrAge: number | null,
  maxMovie: number | null,
  maxSeries: number | null,
): boolean {
  const cap = type === 'MOVIE' ? maxMovie : maxSeries;
  if (cap === null) return true;
  if (effectiveBrAge === null) return false;
  return effectiveBrAge <= cap;
}

export function scoreCandidatesDeterministically(params: {
  candidates: EngineCandidate[];
  weights: EngineWeightEntry[];
  settings: EngineSettings;
  genrePreferences: EngineGenrePreference[];
  limit: number;
  currentYear?: number;
}): ScoredRecommendation[] {
  const {
    candidates,
    weights,
    settings,
    genrePreferences,
    limit,
    currentYear = new Date().getUTCFullYear(),
  } = params;

  const weightMap = new Map<string, EngineWeightEntry>();
  for (const w of weights) {
    weightMap.set(`${w.dimension}:${w.refKey}`, w);
  }

  const exploreGenres = new Set(
    genrePreferences.filter((g) => g.mode === 'EXPLORE').map((g) => g.genreId),
  );
  const avoidGenres = new Set(
    genrePreferences.filter((g) => g.mode === 'AVOID').map((g) => g.genreId),
  );

  const persMult = settings.smartEnabled
    ? level3Multiplier(settings.personalizationLevel)
    : 0;
  const extMult = level3Multiplier(settings.externalRatingInfluence);

  interface InternalScored {
    contentId: number;
    score: number;
    tasteImpact: number;
    exploreMatch: boolean;
    isHiddenGem: boolean;
    factors: RecommendationFactors;
    flags: RecommendationFlags;
  }

  const scored: InternalScored[] = [];

  for (const candidate of candidates) {
    if (
      !isCandidateAllowedByBrAgeCap(
        candidate.type,
        candidate.effectiveBrAge,
        settings.maxCertificationMovie,
        settings.maxCertificationSeries,
      )
    ) {
      continue;
    }

    let rawScore = 50;
    let tasteImpact = 0;
    const detailed: RecommendationFactorDetail[] = [];

    // 1. Taste weights
    if (settings.smartEnabled) {
      for (const genreId of candidate.genreIds) {
        const w = weightMap.get(`GENRE:${genreId}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 6 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'GENRE',
            label: w.label || candidate.genreNames.get(genreId) || `Gênero ${genreId}`,
            impact,
            reason:
              impact >= 0
                ? `Afinidade positiva com o gênero ${w.label || candidate.genreNames.get(genreId) || genreId}`
                : `Menor afinidade com o gênero ${w.label || candidate.genreNames.get(genreId) || genreId}`,
          });
        }
      }

      for (const personId of candidate.personIds) {
        const w = weightMap.get(`PERSON:${personId}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 4 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'PERSON',
            label: w.label || candidate.personNames.get(personId) || `Pessoa ${personId}`,
            impact,
            reason: `Relacionado a ${w.label || candidate.personNames.get(personId) || personId}`,
          });
        }
      }

      for (const franchiseId of candidate.franchiseIds) {
        const w = weightMap.get(`FRANCHISE:${franchiseId}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 7 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'FRANCHISE',
            label:
              w.label || candidate.franchiseNames.get(franchiseId) || `Franquia ${franchiseId}`,
            impact,
            reason: `Parte da franquia ${w.label || candidate.franchiseNames.get(franchiseId) || franchiseId}`,
          });
        }
      }

      for (const keywordId of candidate.keywordIds) {
        const w = weightMap.get(`KEYWORD:${keywordId}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 2.5 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'KEYWORD',
            label: w.label || candidate.keywordNames.get(keywordId) || `Tema ${keywordId}`,
            impact,
            reason: `Tema recorrente: ${w.label || candidate.keywordNames.get(keywordId) || keywordId}`,
          });
        }
      }

      if (candidate.releaseYear !== null) {
        const decade = `${Math.floor(candidate.releaseYear / 10) * 10}s`;
        const w = weightMap.get(`DECADE:${decade}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 2 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'DECADE',
            label: decade,
            impact,
            reason: `Preferência pela década de ${decade}`,
          });
        }
      }

      for (const country of candidate.originCountries) {
        const w = weightMap.get(`COUNTRY:${country.toUpperCase()}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 2 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'COUNTRY',
            label: w.label || country.toUpperCase(),
            impact,
            reason: `Afinidade por produções de ${w.label || country.toUpperCase()}`,
          });
        }
      }

      if (candidate.originalLanguage) {
        const lang = candidate.originalLanguage.toLowerCase();
        const w = weightMap.get(`LANGUAGE:${lang}`);
        if (w && w.effectiveWeight !== 0) {
          const impact = Number((w.effectiveWeight * 2 * persMult).toFixed(1));
          rawScore += impact;
          tasteImpact += impact;
          detailed.push({
            dimension: 'LANGUAGE',
            label: w.label || lang,
            impact,
            reason: `Afinidade com idioma original ${w.label || lang}`,
          });
        }
      }
    }

    // 2. Genre explore / avoid (RF117)
    let exploreMatch = false;
    for (const genreId of candidate.genreIds) {
      const gName = candidate.genreNames.get(genreId) ?? `Gênero ${genreId}`;
      if (exploreGenres.has(genreId)) {
        exploreMatch = true;
        rawScore += 12;
        detailed.push({
          dimension: 'EXPLORE_GENRE',
          label: gName,
          impact: 12,
          reason: `Gênero marcado para explorar: ${gName}`,
        });
      }
      if (avoidGenres.has(genreId)) {
        rawScore -= 35;
        detailed.push({
          dimension: 'AVOID_GENRE',
          label: gName,
          impact: -35,
          reason: `Gênero marcado para evitar: ${gName}`,
        });
      }
    }

    // 3. ContentMix (RF112)
    if (settings.contentMix === 'PRIORITIZE_MOVIES') {
      const impact = candidate.type === 'MOVIE' ? 8 : -4;
      rawScore += impact;
      detailed.push({
        dimension: 'CONTENT_MIX',
        label: candidate.type === 'MOVIE' ? 'Filmes' : 'Séries',
        impact,
        reason: 'Preferência configurada para priorizar filmes',
      });
    } else if (settings.contentMix === 'PRIORITIZE_SERIES') {
      const impact = candidate.type === 'SERIES' ? 8 : -4;
      rawScore += impact;
      detailed.push({
        dimension: 'CONTENT_MIX',
        label: candidate.type === 'SERIES' ? 'Séries' : 'Filmes',
        impact,
        reason: 'Preferência configurada para priorizar séries',
      });
    }

    // 4. Era preference (RF116)
    if (candidate.releaseYear !== null) {
      if (settings.eraPreference === 'RECENT' && candidate.releaseYear >= currentYear - 5) {
        rawScore += 7;
        detailed.push({
          dimension: 'ERA',
          label: String(candidate.releaseYear),
          impact: 7,
          reason: 'Lançamento recente alinhado à sua preferência de época',
        });
      } else if (settings.eraPreference === 'CLASSIC' && candidate.releaseYear <= 2000) {
        rawScore += 7;
        detailed.push({
          dimension: 'ERA',
          label: String(candidate.releaseYear),
          impact: 7,
          reason: 'Clássico alinhado à sua preferência de época',
        });
      }
    }

    // 5. Countries & Languages (RF119)
    if (
      settings.preferredCountries.length > 0 &&
      candidate.originCountries.some((c) => settings.preferredCountries.includes(c))
    ) {
      rawScore += 5;
      detailed.push({
        dimension: 'COUNTRY',
        label: candidate.originCountries.join(', '),
        impact: 5,
        reason: 'País de origem entre seus preferidos',
      });
    }
    if (
      settings.preferredLanguages.length > 0 &&
      candidate.originalLanguage &&
      settings.preferredLanguages.includes(candidate.originalLanguage)
    ) {
      rawScore += 5;
      detailed.push({
        dimension: 'LANGUAGE',
        label: candidate.originalLanguage,
        impact: 5,
        reason: 'Idioma original entre seus preferidos',
      });
    }

    // 6. External ratings (RF123 / RF124)
    const extAvg = computeExternalRatingAverage(candidate, settings.externalRatingSources);
    let belowMinExternalRating = false;
    if (extAvg !== null) {
      const ratingDelta = Number(((extAvg - 6.0) * 3.5 * extMult).toFixed(1));
      if (ratingDelta !== 0) {
        rawScore += ratingDelta;
        detailed.push({
          dimension: 'EXTERNAL_RATING',
          label: `${extAvg}/10`,
          impact: ratingDelta,
          reason:
            ratingDelta >= 0
              ? `Boa avaliação externa (${extAvg}/10)`
              : `Avaliação externa modesta (${extAvg}/10)`,
        });
      }
      if (
        settings.minExternalRating !== null &&
        extAvg < settings.minExternalRating
      ) {
        belowMinExternalRating = true;
        rawScore -= 20;
        detailed.push({
          dimension: 'MIN_RATING',
          label: `${extAvg} < ${settings.minExternalRating}`,
          impact: -20,
          reason: `Abaixo da nota mínima configurada (${settings.minExternalRating})`,
        });
      }
    }

    // 7. Popularity & Boldness (RF113 / RF114 / RF118)
    const popPref =
      candidate.type === 'MOVIE' ? settings.moviePopularity : settings.seriesPopularity;
    const pop = candidate.tmdbPopularity ?? 0;
    const votes = candidate.tmdbVoteCount ?? 0;
    const isHiddenGem = (extAvg ?? 0) >= 7.0 && (votes < 500 || pop < 25);

    if (popPref === 'POPULAR') {
      const impact = Number((Math.min(Math.log10(pop + 1), 3) * 3).toFixed(1));
      rawScore += impact;
    } else if (popPref === 'OBSCURE') {
      const impact = pop < 25 ? 9 : -4;
      rawScore += impact;
      if (impact > 0) {
        detailed.push({
          dimension: 'POPULARITY',
          label: 'Fora do óbvio',
          impact,
          reason: 'Título menos mainstream alinhado à sua preferência',
        });
      }
    } else {
      rawScore += Number((Math.min(Math.log10(pop + 1), 2.5) * 1.5).toFixed(1));
    }

    if (settings.boldness === 'HIGH' && isHiddenGem) {
      rawScore += 6;
      detailed.push({
        dimension: 'BOLDNESS',
        label: 'Descoberta ousada',
        impact: 6,
        reason: 'Sugestão de descoberta bem avaliada fora do circuito comum',
      });
    } else if (settings.boldness === 'LOW' && votes >= 500) {
      rawScore += 4;
    }

    // 8. Watchlist priority boost for un-watched saved items
    if (candidate.inWishlist) {
      rawScore += 4;
      detailed.push({
        dimension: 'WISHLIST',
        label: 'Na sua Watchlist',
        impact: 4,
        reason: 'Título salvo na sua Watchlist ainda não assistido',
      });
    }

    // 9. RF138: séries abandonadas podem retornar com prioridade reduzida
    if (candidate.abandonedSeries) {
      rawScore -= 25;
      detailed.push({
        dimension: 'TYPE',
        label: 'Série abandonada',
        impact: -25,
        reason: 'Série marcada como abandonada anteriormente (prioridade reduzida)',
      });
    }

    const clamped = Math.max(0, Math.min(100, Number(rawScore.toFixed(1))));

    detailed.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
    const topPositive = detailed.filter((d) => d.impact > 0).slice(0, 2);
    const simple =
      topPositive.length > 0
        ? `${topPositive.map((d) => d.reason).join(' e ')}.`
        : 'Sugestão equilibrada com base nas suas preferências e catálogo.';

    const flags: RecommendationFlags = {
      ...(candidate.inWishlist ? { inWishlist: true } : {}),
      ...(candidate.abandonedSeries ? { isAbandonedSeries: true } : {}),
      ...(votes < 50 ? { lowVoteCount: true } : {}),
      ...(belowMinExternalRating ? { belowMinExternalRating: true } : {}),
    };

    scored.push({
      contentId: candidate.id,
      score: clamped,
      tasteImpact,
      exploreMatch,
      isHiddenGem,
      factors: {
        simple,
        detailed: detailed.slice(0, 6),
      },
      flags,
    });
  }

  // Deterministic tie-breaker: score DESC, contentId ASC
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.contentId - b.contentId;
  });

  const maxTotal = Math.min(limit, scored.length);
  const assigned = new Set<number>();
  const result: ScoredRecommendation[] = [];

  const pushToSection = (section: string, items: InternalScored[], maxCount: number) => {
    let rank = 1;
    for (const entry of items) {
      if (result.length >= maxTotal) break;
      if (assigned.has(entry.contentId)) continue;
      if (rank > maxCount) break;
      assigned.add(entry.contentId);
      result.push({
        contentId: entry.contentId,
        section,
        rank: rank++,
        score: entry.score,
        level: computeCompatibilityLevel(entry.score),
        factors: entry.factors,
        flags: entry.flags,
      });
    }
  };

  // Partition into meaningful sections cleanly without duplicating items across sections.
  // BEST_MATCH claims the highest-scoring items first, followed by thematic sections drawn from all scored candidates.
  const bestMatchCount = Math.max(1, Math.min(maxTotal, Math.ceil(limit / 3)));
  const perSection = Math.max(2, Math.ceil(limit / 4));
  pushToSection('BEST_MATCH', scored, bestMatchCount);
  pushToSection(
    'BECAUSE_YOU_LIKED',
    scored.filter((s) => s.tasteImpact > 0),
    perSection,
  );
  pushToSection(
    'EXPLORE_GENRES',
    scored.filter((s) => s.exploreMatch),
    perSection,
  );
  pushToSection(
    'HIDDEN_GEMS',
    scored.filter((s) => s.isHiddenGem),
    perSection,
  );
  // Fill any remaining capacity into BEST_MATCH
  const existingBestCount = result.filter((r) => r.section === 'BEST_MATCH').length;
  let extraRank = existingBestCount + 1;
  for (const entry of scored) {
    if (result.length >= maxTotal) break;
    if (assigned.has(entry.contentId)) continue;
    assigned.add(entry.contentId);
    result.push({
      contentId: entry.contentId,
      section: 'BEST_MATCH',
      rank: extraRank++,
      score: entry.score,
      level: computeCompatibilityLevel(entry.score),
      factors: entry.factors,
      flags: entry.flags,
    });
  }

  // Order sections consistently: BEST_MATCH first, then BECAUSE_YOU_LIKED, EXPLORE_GENRES, HIDDEN_GEMS
  const sectionOrder: Record<string, number> = {
    BEST_MATCH: 1,
    BECAUSE_YOU_LIKED: 2,
    EXPLORE_GENRES: 3,
    HIDDEN_GEMS: 4,
  };

  result.sort((a, b) => {
    const sa = sectionOrder[a.section] ?? 99;
    const sb = sectionOrder[b.section] ?? 99;
    if (sa !== sb) return sa - sb;
    return a.rank - b.rank;
  });

  return result;
}
