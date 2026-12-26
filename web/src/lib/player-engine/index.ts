import type { PlayerEngine, PlayerSource, PlayerTrack } from './types';

export * from './types';
export * from './platform-engines';
export * from './html5-adapter';
export * from './tizen-avplay-adapter';
export * from './android-native-adapter';
export * from './hls-rolling-cache';
export * from './next-episode-prewarmer';

function findMatchingTrack(
  candidates: PlayerTrack[],
  previous: PlayerTrack,
): PlayerTrack | undefined {
  return (
    candidates.find((t) => t.id === previous.id) ??
    candidates.find(
      (t) =>
        t.language.toLowerCase() === previous.language.toLowerCase() &&
        t.label.toLowerCase() === previous.label.toLowerCase(),
    ) ??
    candidates.find(
      (t) => t.language.toLowerCase() === previous.language.toLowerCase(),
    )
  );
}

export async function switchPlayerEngineSeamlessly(
  currentEngine: PlayerEngine | null,
  nextEngineFactory: () => PlayerEngine,
  source: PlayerSource,
): Promise<{ engine: PlayerEngine; restoredPositionMs: number }> {
  let restoredPositionMs = 0;
  let activeAudio: PlayerTrack | undefined;
  let activeSubtitle: PlayerTrack | undefined;

  if (currentEngine) {
    try {
      const pos = currentEngine.getCurrentPosition();
      if (typeof pos === 'number' && Number.isFinite(pos) && pos > 0) {
        restoredPositionMs = Math.round(pos);
      }
    } catch {
      restoredPositionMs = 0;
    }

    try {
      activeAudio = currentEngine.getAudioTracks().find((t) => t.active);
    } catch {
      activeAudio = undefined;
    }

    try {
      activeSubtitle = currentEngine.getSubtitleTracks().find((t) => t.active);
    } catch {
      activeSubtitle = undefined;
    }

    try {
      currentEngine.destroy();
    } catch {
      // Ignore teardown errors from failing engine
    }
  }

  const nextEngine = nextEngineFactory();
  await nextEngine.load(source, restoredPositionMs);

  if (activeAudio) {
    const nextAudioTracks = nextEngine.getAudioTracks();
    const matchedAudio = findMatchingTrack(nextAudioTracks, activeAudio);
    if (matchedAudio) {
      nextEngine.setAudioTrack(matchedAudio.id);
    }
  }

  if (activeSubtitle) {
    const nextSubTracks = nextEngine.getSubtitleTracks();
    const matchedSub = findMatchingTrack(nextSubTracks, activeSubtitle);
    if (matchedSub) {
      nextEngine.setSubtitleTrack(matchedSub.id);
    }
  }

  return { engine: nextEngine, restoredPositionMs };
}
