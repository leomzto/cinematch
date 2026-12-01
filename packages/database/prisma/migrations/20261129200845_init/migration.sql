-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('MOVIE', 'SERIES');

-- CreateEnum
CREATE TYPE "ProductionStatus" AS ENUM ('RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION', 'RELEASED', 'RETURNING', 'ENDED', 'CANCELED', 'PILOT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CreditRole" AS ENUM ('ACTOR', 'DIRECTOR', 'CREATOR', 'WRITER', 'PRODUCER', 'OTHER');

-- CreateEnum
CREATE TYPE "FranchiseEntryKind" AS ENUM ('MAIN', 'SEQUEL', 'PREQUEL', 'SPINOFF', 'REMAKE', 'REBOOT', 'ADAPTATION');

-- CreateEnum
CREATE TYPE "ProviderKind" AS ENUM ('SUBSCRIPTION', 'FREE', 'ADS', 'RENT', 'BUY');

-- CreateEnum
CREATE TYPE "Theme" AS ENUM ('LIGHT', 'DARK', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ViewMode" AS ENUM ('GRID', 'LIST');

-- CreateEnum
CREATE TYPE "Level3" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ContentMix" AS ENUM ('BALANCED', 'PRIORITIZE_MOVIES', 'PRIORITIZE_SERIES');

-- CreateEnum
CREATE TYPE "PopularityPreference" AS ENUM ('POPULAR', 'BALANCED', 'OBSCURE');

-- CreateEnum
CREATE TYPE "EraPreference" AS ENUM ('RECENT', 'BALANCED', 'CLASSIC');

-- CreateEnum
CREATE TYPE "GenrePreferenceMode" AS ENUM ('EXPLORE', 'AVOID');

-- CreateEnum
CREATE TYPE "SwipeAction" AS ENUM ('WATCHED_LIKED', 'WATCHED_DISLIKED', 'WISHLIST', 'SKIP');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('OPEN', 'FINISHED');

-- CreateEnum
CREATE TYPE "SeriesStatus" AS ENUM ('WANT_TO_WATCH', 'WATCHING', 'PAUSED', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "StatusSource" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('MOVIE_WATCHED', 'MOVIE_SESSION', 'EPISODE_WATCHED', 'SEASON_WATCHED', 'SERIES_STATUS_CHANGED', 'RATING_CHANGED', 'FAVORITE_ADDED', 'FAVORITE_REMOVED', 'WISHLIST_ADDED', 'WISHLIST_REMOVED', 'WATCHED_REMOVED', 'COLLECTION_CHANGED', 'COOP_CHOICE', 'OTHER');

-- CreateEnum
CREATE TYPE "BlockTarget" AS ENUM ('CONTENT', 'PERSON', 'FRANCHISE');

-- CreateEnum
CREATE TYPE "CollectionKind" AS ENUM ('MANUAL', 'SMART');

-- CreateEnum
CREATE TYPE "CoverMode" AS ENUM ('AUTO', 'POSTER', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CollectionItemState" AS ENUM ('INCLUDED', 'EXCLUDED');

-- CreateEnum
CREATE TYPE "ItemSource" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "CompatibilityLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "FeedbackValue" AS ENUM ('RELEVANT', 'IRRELEVANT');

-- CreateEnum
CREATE TYPE "TasteProfileKind" AS ENUM ('GENERAL', 'CLUSTER');

-- CreateEnum
CREATE TYPE "TasteDimension" AS ENUM ('GENRE', 'PERSON', 'FRANCHISE', 'KEYWORD', 'COUNTRY', 'LANGUAGE', 'DECADE', 'STYLE');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('NEW_EPISODE', 'NEW_SEASON', 'RECOMMENDATION', 'UPCOMING_RELEASE', 'COOP', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationFrequency" AS ENUM ('INSTANT', 'DAILY', 'WEEKLY', 'OFF');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('WEB', 'ANDROID', 'IOS');

-- CreateEnum
CREATE TYPE "CoopRoomStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CoopRoundStatus" AS ENUM ('ACTIVE', 'FINISHED');

-- CreateEnum
CREATE TYPE "CoopRoundEndReason" AS ENUM ('TARGET_REACHED', 'CATALOG_EXHAUSTED', 'QUORUM_UNREACHABLE', 'INSUFFICIENT_PARTICIPANTS', 'ROOM_CLOSED');

-- CreateEnum
CREATE TYPE "CoopChoiceMethod" AS ENUM ('RANDOM', 'MANUAL');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'PROCESSING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ExportKind" AS ENUM ('MY_LIST', 'HISTORY_DIARY', 'FULL_ACCOUNT', 'RETROSPECTIVE');

-- CreateEnum
CREATE TYPE "ExportFormat" AS ENUM ('CSV', 'JSON', 'PDF', 'PNG');

-- CreateTable
CREATE TABLE "Content" (
    "id" SERIAL NOT NULL,
    "type" "ContentType" NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "imdbId" TEXT,
    "originalTitle" TEXT NOT NULL,
    "originalLanguage" TEXT,
    "originCountries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "releaseDate" DATE,
    "releaseYear" INTEGER,
    "status" "ProductionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "statusRaw" TEXT,
    "runtimeMinutes" INTEGER,
    "posterPath" TEXT,
    "backdropPath" TEXT,
    "tmdbRating" DOUBLE PRECISION,
    "tmdbVoteCount" INTEGER,
    "tmdbPopularity" DOUBLE PRECISION,
    "imdbRating" DOUBLE PRECISION,
    "imdbVoteCount" INTEGER,
    "metascore" INTEGER,
    "rottenTomatoes" INTEGER,
    "awardsText" TEXT,
    "effectiveBrAge" INTEGER,
    "tmdbFetchedAt" TIMESTAMP(3),
    "omdbFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentTranslation" (
    "id" SERIAL NOT NULL,
    "contentId" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "overview" TEXT,
    "tagline" TEXT,

    CONSTRAINT "ContentTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Series" (
    "contentId" INTEGER NOT NULL,
    "numberOfSeasons" INTEGER,
    "numberOfEpisodes" INTEGER,
    "inProduction" BOOLEAN,
    "lastAirDate" DATE,
    "nextEpisodeAirDate" DATE,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("contentId")
);

-- CreateTable
CREATE TABLE "Season" (
    "id" SERIAL NOT NULL,
    "seriesId" INTEGER NOT NULL,
    "tmdbId" INTEGER,
    "seasonNumber" INTEGER NOT NULL,
    "name" TEXT,
    "airDate" DATE,
    "episodeCount" INTEGER,
    "posterPath" TEXT,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Episode" (
    "id" SERIAL NOT NULL,
    "seasonId" INTEGER NOT NULL,
    "tmdbId" INTEGER,
    "episodeNumber" INTEGER NOT NULL,
    "name" TEXT,
    "overview" TEXT,
    "airDate" DATE,
    "runtimeMinutes" INTEGER,
    "stillPath" TEXT,
    "tmdbRating" DOUBLE PRECISION,
    "tmdbVoteCount" INTEGER,

    CONSTRAINT "Episode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Person" (
    "id" SERIAL NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "profilePath" TEXT,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonOnContent" (
    "id" SERIAL NOT NULL,
    "contentId" INTEGER NOT NULL,
    "personId" INTEGER NOT NULL,
    "role" "CreditRole" NOT NULL,
    "character" TEXT,
    "castOrder" INTEGER,
    "tmdbCreditId" TEXT,

    CONSTRAINT "PersonOnContent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Franchise" (
    "id" SERIAL NOT NULL,
    "tmdbCollectionId" INTEGER,
    "name" TEXT NOT NULL,

    CONSTRAINT "Franchise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentFranchise" (
    "contentId" INTEGER NOT NULL,
    "franchiseId" INTEGER NOT NULL,
    "releaseOrder" INTEGER,
    "chronologicalOrder" INTEGER,
    "kind" "FranchiseEntryKind",

    CONSTRAINT "ContentFranchise_pkey" PRIMARY KEY ("contentId","franchiseId")
);

-- CreateTable
CREATE TABLE "Genre" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Genre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentGenre" (
    "contentId" INTEGER NOT NULL,
    "genreId" INTEGER NOT NULL,

    CONSTRAINT "ContentGenre_pkey" PRIMARY KEY ("contentId","genreId")
);

-- CreateTable
CREATE TABLE "Keyword" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Keyword_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentKeyword" (
    "contentId" INTEGER NOT NULL,
    "keywordId" INTEGER NOT NULL,

    CONSTRAINT "ContentKeyword_pkey" PRIMARY KEY ("contentId","keywordId")
);

-- CreateTable
CREATE TABLE "ContentCertification" (
    "id" SERIAL NOT NULL,
    "contentId" INTEGER NOT NULL,
    "country" TEXT NOT NULL,
    "certification" TEXT NOT NULL,
    "brEquivalentAge" INTEGER,

    CONSTRAINT "ContentCertification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentVideo" (
    "id" SERIAL NOT NULL,
    "contentId" INTEGER NOT NULL,
    "site" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT,
    "kind" TEXT,
    "language" TEXT,

    CONSTRAINT "ContentVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StreamingProvider" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "logoPath" TEXT,

    CONSTRAINT "StreamingProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentAvailability" (
    "id" SERIAL NOT NULL,
    "contentId" INTEGER NOT NULL,
    "providerId" INTEGER NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'BR',
    "kind" "ProviderKind" NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentAvailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "displayName" TEXT,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "deletionRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "userId" UUID NOT NULL,
    "languageUi" TEXT NOT NULL DEFAULT 'pt-BR',
    "languageContent" TEXT NOT NULL DEFAULT 'pt-BR',
    "theme" "Theme" NOT NULL DEFAULT 'SYSTEM',
    "preferredCountries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "preferredLanguages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "smartEnabled" BOOLEAN NOT NULL DEFAULT true,
    "learningEnabled" BOOLEAN NOT NULL DEFAULT true,
    "personalizationLevel" "Level3" NOT NULL DEFAULT 'MEDIUM',
    "skipReappearDays" INTEGER NOT NULL DEFAULT 7,
    "promptRatingAfterWatched" BOOLEAN NOT NULL DEFAULT false,
    "smartCollectionsAutomation" BOOLEAN NOT NULL DEFAULT true,
    "abandonAfterDays" INTEGER DEFAULT 90,
    "maxCertificationMovie" INTEGER,
    "maxCertificationSeries" INTEGER,
    "strictSpoilerProtection" BOOLEAN NOT NULL DEFAULT false,
    "contentMix" "ContentMix" NOT NULL DEFAULT 'BALANCED',
    "moviePopularity" "PopularityPreference" NOT NULL DEFAULT 'BALANCED',
    "seriesPopularity" "PopularityPreference" NOT NULL DEFAULT 'BALANCED',
    "eraPreference" "EraPreference" NOT NULL DEFAULT 'BALANCED',
    "boldness" "Level3" NOT NULL DEFAULT 'MEDIUM',
    "externalRatingInfluence" "Level3" NOT NULL DEFAULT 'MEDIUM',
    "externalRatingSources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minExternalRating" DOUBLE PRECISION,
    "recommendationSectionLayout" JSONB,
    "listViewMode" "ViewMode" NOT NULL DEFAULT 'GRID',
    "searchViewMode" "ViewMode" NOT NULL DEFAULT 'GRID',
    "collectionViewMode" "ViewMode" NOT NULL DEFAULT 'GRID',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" UUID NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "frequency" "NotificationFrequency" NOT NULL DEFAULT 'INSTANT',

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId","category")
);

-- CreateTable
CREATE TABLE "UserGenrePreference" (
    "userId" UUID NOT NULL,
    "genreId" INTEGER NOT NULL,
    "mode" "GenrePreferenceMode" NOT NULL,

    CONSTRAINT "UserGenrePreference_pkey" PRIMARY KEY ("userId","genreId")
);

-- CreateTable
CREATE TABLE "UserStreamingProvider" (
    "userId" UUID NOT NULL,
    "providerId" INTEGER NOT NULL,

    CONSTRAINT "UserStreamingProvider_pkey" PRIMARY KEY ("userId","providerId")
);

-- CreateTable
CREATE TABLE "BlockedEntity" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "target" "BlockTarget" NOT NULL,
    "contentId" INTEGER,
    "personId" INTEGER,
    "franchiseId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlockedEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserContent" (
    "userId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "isWatched" BOOLEAN NOT NULL DEFAULT false,
    "watchedAddedAt" TIMESTAMP(3),
    "inWishlist" BOOLEAN NOT NULL DEFAULT false,
    "wishlistAddedAt" TIMESTAMP(3),
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "favoriteAddedAt" TIMESTAMP(3),
    "liked" BOOLEAN,
    "rating" INTEGER,
    "ratedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserContent_pkey" PRIMARY KEY ("userId","contentId")
);

-- CreateTable
CREATE TABLE "WatchSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'FINISHED',
    "watchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hasTime" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "rating" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WatchSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Swipe" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "action" "SwipeAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "previousState" JSONB,

    CONSTRAINT "Swipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSeries" (
    "userId" UUID NOT NULL,
    "seriesId" INTEGER NOT NULL,
    "status" "SeriesStatus" NOT NULL DEFAULT 'WANT_TO_WATCH',
    "statusSource" "StatusSource" NOT NULL DEFAULT 'USER',
    "notifyNewEpisodes" BOOLEAN,
    "lastInteractionAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "abandonedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSeries_pkey" PRIMARY KEY ("userId","seriesId")
);

-- CreateTable
CREATE TABLE "UserSeasonRating" (
    "userId" UUID NOT NULL,
    "seasonId" INTEGER NOT NULL,
    "rating" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSeasonRating_pkey" PRIMARY KEY ("userId","seasonId")
);

-- CreateTable
CREATE TABLE "UserEpisodeProgress" (
    "userId" UUID NOT NULL,
    "episodeId" INTEGER NOT NULL,
    "watched" BOOLEAN NOT NULL DEFAULT false,
    "watchedAt" TIMESTAMP(3),
    "rating" INTEGER,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserEpisodeProgress_pkey" PRIMARY KEY ("userId","episodeId")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "ActivityType" NOT NULL,
    "contentId" INTEGER,
    "episodeId" INTEGER,
    "sessionId" UUID,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hasTime" BOOLEAN NOT NULL DEFAULT false,
    "rating" INTEGER,
    "note" TEXT,
    "metadata" JSONB,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiaryEntry" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "body" TEXT NOT NULL,
    "contentId" INTEGER,
    "sessionId" UUID,
    "activityId" UUID,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiaryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchHistory" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "query" TEXT NOT NULL,
    "filters" JSONB,
    "searchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedSearch" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT,
    "filters" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedSearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Collection" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "CollectionKind" NOT NULL DEFAULT 'MANUAL',
    "smartCriteria" JSONB,
    "coverMode" "CoverMode" NOT NULL DEFAULT 'AUTO',
    "coverContentId" INTEGER,
    "coverImageKey" TEXT,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "shareToken" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionItem" (
    "collectionId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "state" "CollectionItemState" NOT NULL DEFAULT 'INCLUDED',
    "source" "ItemSource" NOT NULL DEFAULT 'USER',
    "position" INTEGER,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionItem_pkey" PRIMARY KEY ("collectionId","contentId")
);

-- CreateTable
CREATE TABLE "SmartCollectionSuggestion" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "collectionId" UUID,
    "name" TEXT,
    "criteria" JSONB NOT NULL,
    "preview" JSONB,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "SmartCollectionSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TasteProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "TasteProfileKind" NOT NULL DEFAULT 'GENERAL',
    "name" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "learningSince" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TasteProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TasteWeight" (
    "profileId" UUID NOT NULL,
    "dimension" "TasteDimension" NOT NULL,
    "refKey" TEXT NOT NULL,
    "learnedWeight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "manualWeight" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TasteWeight_pkey" PRIMARY KEY ("profileId","dimension","refKey")
);

-- CreateTable
CREATE TABLE "TasteSnapshot" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "weights" JSONB NOT NULL,

    CONSTRAINT "TasteSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationBatch" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recommendation" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "level" "CompatibilityLevel" NOT NULL,
    "factors" JSONB NOT NULL,
    "flags" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Recommendation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationFeedback" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "recommendationId" UUID,
    "value" "FeedbackValue" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushDevice" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "fcmToken" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "userAgent" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "contentId" INTEGER,
    "link" TEXT,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserReleaseAlert" (
    "userId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserReleaseAlert_pkey" PRIMARY KEY ("userId","contentId")
);

-- CreateTable
CREATE TABLE "CoopRoom" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "ownerId" UUID,
    "status" "CoopRoomStatus" NOT NULL DEFAULT 'OPEN',
    "inviteExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "CoopRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoopParticipant" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "userId" UUID,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "alias" TEXT,
    "anonymizedAt" TIMESTAMP(3),

    CONSTRAINT "CoopParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoopRound" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "CoopRoundStatus" NOT NULL DEFAULT 'ACTIVE',
    "endReason" "CoopRoundEndReason",
    "participantCount" INTEGER NOT NULL,
    "requiredVotes" INTEGER NOT NULL,
    "targetMatches" INTEGER NOT NULL DEFAULT 3,
    "matchCount" INTEGER NOT NULL DEFAULT 0,
    "filters" JSONB,
    "chosenContentId" INTEGER,
    "chosenMethod" "CoopChoiceMethod",
    "chosenAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "CoopRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoopRoundParticipant" (
    "roundId" UUID NOT NULL,
    "participantId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "exitedAt" TIMESTAMP(3),

    CONSTRAINT "CoopRoundParticipant_pkey" PRIMARY KEY ("roundId","participantId")
);

-- CreateTable
CREATE TABLE "CoopRoundContent" (
    "roundId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "matchedAt" TIMESTAMP(3),

    CONSTRAINT "CoopRoundContent_pkey" PRIMARY KEY ("roundId","contentId")
);

-- CreateTable
CREATE TABLE "CoopVote" (
    "roundId" UUID NOT NULL,
    "participantId" UUID NOT NULL,
    "contentId" INTEGER NOT NULL,
    "liked" BOOLEAN NOT NULL,
    "votedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoopVote_pkey" PRIMARY KEY ("roundId","participantId","contentId")
);

-- CreateTable
CREATE TABLE "YearlyRetrospective" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "snapshot" JSONB,
    "imageKey" TEXT,
    "pdfKey" TEXT,
    "shareToken" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YearlyRetrospective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataExport" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "ExportKind" NOT NULL,
    "format" "ExportFormat" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "objectKey" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "DataExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Content_imdbId_key" ON "Content"("imdbId");

-- CreateIndex
CREATE INDEX "Content_type_releaseYear_idx" ON "Content"("type", "releaseYear");

-- CreateIndex
CREATE INDEX "Content_type_tmdbPopularity_idx" ON "Content"("type", "tmdbPopularity");

-- CreateIndex
CREATE INDEX "Content_releaseDate_idx" ON "Content"("releaseDate");

-- CreateIndex
CREATE INDEX "Content_type_effectiveBrAge_idx" ON "Content"("type", "effectiveBrAge");

-- CreateIndex
CREATE UNIQUE INDEX "Content_type_tmdbId_key" ON "Content"("type", "tmdbId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentTranslation_contentId_language_key" ON "ContentTranslation"("contentId", "language");

-- CreateIndex
CREATE UNIQUE INDEX "Season_tmdbId_key" ON "Season"("tmdbId");

-- CreateIndex
CREATE UNIQUE INDEX "Season_seriesId_seasonNumber_key" ON "Season"("seriesId", "seasonNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Episode_tmdbId_key" ON "Episode"("tmdbId");

-- CreateIndex
CREATE INDEX "Episode_airDate_idx" ON "Episode"("airDate");

-- CreateIndex
CREATE UNIQUE INDEX "Episode_seasonId_episodeNumber_key" ON "Episode"("seasonId", "episodeNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Person_tmdbId_key" ON "Person"("tmdbId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonOnContent_tmdbCreditId_key" ON "PersonOnContent"("tmdbCreditId");

-- CreateIndex
CREATE INDEX "PersonOnContent_contentId_role_castOrder_idx" ON "PersonOnContent"("contentId", "role", "castOrder");

-- CreateIndex
CREATE INDEX "PersonOnContent_personId_role_idx" ON "PersonOnContent"("personId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "Franchise_tmdbCollectionId_key" ON "Franchise"("tmdbCollectionId");

-- CreateIndex
CREATE INDEX "ContentFranchise_franchiseId_idx" ON "ContentFranchise"("franchiseId");

-- CreateIndex
CREATE INDEX "ContentGenre_genreId_idx" ON "ContentGenre"("genreId");

-- CreateIndex
CREATE INDEX "ContentKeyword_keywordId_idx" ON "ContentKeyword"("keywordId");

-- CreateIndex
CREATE INDEX "ContentCertification_country_brEquivalentAge_idx" ON "ContentCertification"("country", "brEquivalentAge");

-- CreateIndex
CREATE UNIQUE INDEX "ContentCertification_contentId_country_key" ON "ContentCertification"("contentId", "country");

-- CreateIndex
CREATE UNIQUE INDEX "ContentVideo_contentId_site_key_key" ON "ContentVideo"("contentId", "site", "key");

-- CreateIndex
CREATE INDEX "ContentAvailability_providerId_country_kind_idx" ON "ContentAvailability"("providerId", "country", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "ContentAvailability_contentId_providerId_country_kind_key" ON "ContentAvailability"("contentId", "providerId", "country", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_expiresAt_idx" ON "PasswordResetToken"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "BlockedEntity_userId_target_idx" ON "BlockedEntity"("userId", "target");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedEntity_userId_contentId_key" ON "BlockedEntity"("userId", "contentId");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedEntity_userId_personId_key" ON "BlockedEntity"("userId", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedEntity_userId_franchiseId_key" ON "BlockedEntity"("userId", "franchiseId");

-- CreateIndex
CREATE INDEX "UserContent_userId_isWatched_watchedAddedAt_idx" ON "UserContent"("userId", "isWatched", "watchedAddedAt");

-- CreateIndex
CREATE INDEX "UserContent_userId_inWishlist_wishlistAddedAt_idx" ON "UserContent"("userId", "inWishlist", "wishlistAddedAt");

-- CreateIndex
CREATE INDEX "UserContent_userId_isFavorite_favoriteAddedAt_idx" ON "UserContent"("userId", "isFavorite", "favoriteAddedAt");

-- CreateIndex
CREATE INDEX "UserContent_contentId_idx" ON "UserContent"("contentId");

-- CreateIndex
CREATE INDEX "WatchSession_userId_contentId_watchedAt_idx" ON "WatchSession"("userId", "contentId", "watchedAt");

-- CreateIndex
CREATE INDEX "WatchSession_userId_watchedAt_idx" ON "WatchSession"("userId", "watchedAt");

-- CreateIndex
CREATE INDEX "Swipe_userId_createdAt_idx" ON "Swipe"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Swipe_userId_contentId_createdAt_idx" ON "Swipe"("userId", "contentId", "createdAt");

-- CreateIndex
CREATE INDEX "UserSeries_userId_status_idx" ON "UserSeries"("userId", "status");

-- CreateIndex
CREATE INDEX "UserSeries_status_lastInteractionAt_idx" ON "UserSeries"("status", "lastInteractionAt");

-- CreateIndex
CREATE INDEX "UserSeries_seriesId_status_idx" ON "UserSeries"("seriesId", "status");

-- CreateIndex
CREATE INDEX "UserEpisodeProgress_userId_watchedAt_idx" ON "UserEpisodeProgress"("userId", "watchedAt");

-- CreateIndex
CREATE INDEX "UserEpisodeProgress_episodeId_idx" ON "UserEpisodeProgress"("episodeId");

-- CreateIndex
CREATE INDEX "Activity_userId_occurredAt_idx" ON "Activity"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "Activity_userId_type_occurredAt_idx" ON "Activity"("userId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "Activity_userId_contentId_idx" ON "Activity"("userId", "contentId");

-- CreateIndex
CREATE INDEX "Activity_sessionId_idx" ON "Activity"("sessionId");

-- CreateIndex
CREATE INDEX "DiaryEntry_userId_entryDate_idx" ON "DiaryEntry"("userId", "entryDate");

-- CreateIndex
CREATE INDEX "DiaryEntry_userId_contentId_idx" ON "DiaryEntry"("userId", "contentId");

-- CreateIndex
CREATE INDEX "DiaryEntry_sessionId_idx" ON "DiaryEntry"("sessionId");

-- CreateIndex
CREATE INDEX "DiaryEntry_activityId_idx" ON "DiaryEntry"("activityId");

-- CreateIndex
CREATE INDEX "SearchHistory_userId_searchedAt_idx" ON "SearchHistory"("userId", "searchedAt");

-- CreateIndex
CREATE INDEX "SavedSearch_userId_idx" ON "SavedSearch"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Collection_shareToken_key" ON "Collection"("shareToken");

-- CreateIndex
CREATE INDEX "Collection_userId_deletedAt_pinned_sortOrder_idx" ON "Collection"("userId", "deletedAt", "pinned", "sortOrder");

-- CreateIndex
CREATE INDEX "CollectionItem_contentId_idx" ON "CollectionItem"("contentId");

-- CreateIndex
CREATE INDEX "SmartCollectionSuggestion_userId_status_idx" ON "SmartCollectionSuggestion"("userId", "status");

-- CreateIndex
CREATE INDEX "SmartCollectionSuggestion_collectionId_idx" ON "SmartCollectionSuggestion"("collectionId");

-- CreateIndex
CREATE INDEX "TasteProfile_userId_kind_idx" ON "TasteProfile"("userId", "kind");

-- CreateIndex
CREATE INDEX "TasteSnapshot_profileId_takenAt_idx" ON "TasteSnapshot"("profileId", "takenAt");

-- CreateIndex
CREATE INDEX "RecommendationBatch_userId_createdAt_idx" ON "RecommendationBatch"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Recommendation_batchId_section_rank_idx" ON "Recommendation"("batchId", "section", "rank");

-- CreateIndex
CREATE INDEX "Recommendation_contentId_idx" ON "Recommendation"("contentId");

-- CreateIndex
CREATE INDEX "RecommendationFeedback_recommendationId_idx" ON "RecommendationFeedback"("recommendationId");

-- CreateIndex
CREATE UNIQUE INDEX "RecommendationFeedback_userId_contentId_key" ON "RecommendationFeedback"("userId", "contentId");

-- CreateIndex
CREATE UNIQUE INDEX "PushDevice_fcmToken_key" ON "PushDevice"("fcmToken");

-- CreateIndex
CREATE INDEX "PushDevice_userId_revokedAt_idx" ON "PushDevice"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "UserReleaseAlert_contentId_idx" ON "UserReleaseAlert"("contentId");

-- CreateIndex
CREATE UNIQUE INDEX "CoopRoom_code_key" ON "CoopRoom"("code");

-- CreateIndex
CREATE INDEX "CoopRoom_ownerId_idx" ON "CoopRoom"("ownerId");

-- CreateIndex
CREATE INDEX "CoopParticipant_userId_idx" ON "CoopParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CoopParticipant_roomId_userId_key" ON "CoopParticipant"("roomId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "CoopParticipant_id_roomId_key" ON "CoopParticipant"("id", "roomId");

-- CreateIndex
CREATE UNIQUE INDEX "CoopRound_roomId_number_key" ON "CoopRound"("roomId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "CoopRound_id_roomId_key" ON "CoopRound"("id", "roomId");

-- CreateIndex
CREATE INDEX "CoopRoundParticipant_participantId_idx" ON "CoopRoundParticipant"("participantId");

-- CreateIndex
CREATE INDEX "CoopRoundContent_contentId_idx" ON "CoopRoundContent"("contentId");

-- CreateIndex
CREATE INDEX "CoopVote_roundId_contentId_idx" ON "CoopVote"("roundId", "contentId");

-- CreateIndex
CREATE UNIQUE INDEX "YearlyRetrospective_shareToken_key" ON "YearlyRetrospective"("shareToken");

-- CreateIndex
CREATE UNIQUE INDEX "YearlyRetrospective_userId_year_key" ON "YearlyRetrospective"("userId", "year");

-- CreateIndex
CREATE INDEX "DataExport_userId_createdAt_idx" ON "DataExport"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "ContentTranslation" ADD CONSTRAINT "ContentTranslation_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("contentId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Episode" ADD CONSTRAINT "Episode_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonOnContent" ADD CONSTRAINT "PersonOnContent_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonOnContent" ADD CONSTRAINT "PersonOnContent_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentFranchise" ADD CONSTRAINT "ContentFranchise_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentFranchise" ADD CONSTRAINT "ContentFranchise_franchiseId_fkey" FOREIGN KEY ("franchiseId") REFERENCES "Franchise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentGenre" ADD CONSTRAINT "ContentGenre_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentGenre" ADD CONSTRAINT "ContentGenre_genreId_fkey" FOREIGN KEY ("genreId") REFERENCES "Genre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentKeyword" ADD CONSTRAINT "ContentKeyword_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentKeyword" ADD CONSTRAINT "ContentKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentCertification" ADD CONSTRAINT "ContentCertification_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentVideo" ADD CONSTRAINT "ContentVideo_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentAvailability" ADD CONSTRAINT "ContentAvailability_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentAvailability" ADD CONSTRAINT "ContentAvailability_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "StreamingProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGenrePreference" ADD CONSTRAINT "UserGenrePreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGenrePreference" ADD CONSTRAINT "UserGenrePreference_genreId_fkey" FOREIGN KEY ("genreId") REFERENCES "Genre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStreamingProvider" ADD CONSTRAINT "UserStreamingProvider_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStreamingProvider" ADD CONSTRAINT "UserStreamingProvider_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "StreamingProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockedEntity" ADD CONSTRAINT "BlockedEntity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockedEntity" ADD CONSTRAINT "BlockedEntity_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockedEntity" ADD CONSTRAINT "BlockedEntity_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockedEntity" ADD CONSTRAINT "BlockedEntity_franchiseId_fkey" FOREIGN KEY ("franchiseId") REFERENCES "Franchise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserContent" ADD CONSTRAINT "UserContent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserContent" ADD CONSTRAINT "UserContent_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchSession" ADD CONSTRAINT "WatchSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchSession" ADD CONSTRAINT "WatchSession_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swipe" ADD CONSTRAINT "Swipe_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swipe" ADD CONSTRAINT "Swipe_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSeries" ADD CONSTRAINT "UserSeries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSeries" ADD CONSTRAINT "UserSeries_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("contentId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSeasonRating" ADD CONSTRAINT "UserSeasonRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSeasonRating" ADD CONSTRAINT "UserSeasonRating_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserEpisodeProgress" ADD CONSTRAINT "UserEpisodeProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserEpisodeProgress" ADD CONSTRAINT "UserEpisodeProgress_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WatchSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WatchSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiaryEntry" ADD CONSTRAINT "DiaryEntry_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchHistory" ADD CONSTRAINT "SearchHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedSearch" ADD CONSTRAINT "SavedSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Collection" ADD CONSTRAINT "Collection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Collection" ADD CONSTRAINT "Collection_coverContentId_fkey" FOREIGN KEY ("coverContentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionItem" ADD CONSTRAINT "CollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionItem" ADD CONSTRAINT "CollectionItem_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmartCollectionSuggestion" ADD CONSTRAINT "SmartCollectionSuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmartCollectionSuggestion" ADD CONSTRAINT "SmartCollectionSuggestion_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteProfile" ADD CONSTRAINT "TasteProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteWeight" ADD CONSTRAINT "TasteWeight_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TasteProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteSnapshot" ADD CONSTRAINT "TasteSnapshot_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "TasteProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecommendationBatch" ADD CONSTRAINT "RecommendationBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recommendation" ADD CONSTRAINT "Recommendation_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "RecommendationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recommendation" ADD CONSTRAINT "Recommendation_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecommendationFeedback" ADD CONSTRAINT "RecommendationFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecommendationFeedback" ADD CONSTRAINT "RecommendationFeedback_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecommendationFeedback" ADD CONSTRAINT "RecommendationFeedback_recommendationId_fkey" FOREIGN KEY ("recommendationId") REFERENCES "Recommendation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserReleaseAlert" ADD CONSTRAINT "UserReleaseAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserReleaseAlert" ADD CONSTRAINT "UserReleaseAlert_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoom" ADD CONSTRAINT "CoopRoom_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopParticipant" ADD CONSTRAINT "CoopParticipant_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "CoopRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopParticipant" ADD CONSTRAINT "CoopParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRound" ADD CONSTRAINT "CoopRound_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "CoopRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRound" ADD CONSTRAINT "CoopRound_chosenContentId_fkey" FOREIGN KEY ("chosenContentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoundParticipant" ADD CONSTRAINT "CoopRoundParticipant_roundId_roomId_fkey" FOREIGN KEY ("roundId", "roomId") REFERENCES "CoopRound"("id", "roomId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoundParticipant" ADD CONSTRAINT "CoopRoundParticipant_participantId_roomId_fkey" FOREIGN KEY ("participantId", "roomId") REFERENCES "CoopParticipant"("id", "roomId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoundParticipant" ADD CONSTRAINT "CoopRoundParticipant_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "CoopRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoundContent" ADD CONSTRAINT "CoopRoundContent_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "CoopRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopRoundContent" ADD CONSTRAINT "CoopRoundContent_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopVote" ADD CONSTRAINT "CoopVote_roundId_participantId_fkey" FOREIGN KEY ("roundId", "participantId") REFERENCES "CoopRoundParticipant"("roundId", "participantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoopVote" ADD CONSTRAINT "CoopVote_roundId_contentId_fkey" FOREIGN KEY ("roundId", "contentId") REFERENCES "CoopRoundContent"("roundId", "contentId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearlyRetrospective" ADD CONSTRAINT "YearlyRetrospective_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataExport" ADD CONSTRAINT "DataExport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- CineMatch — SQL MANUAL PÓS-MIGRATION INICIAL (Candidato v4 — Revisão 7)
-- ============================================================================
-- IMPORTANTE: Este arquivo NÃO é uma migration aplicada automaticamente e NÃO
-- foi executado em PostgreSQL real nesta etapa.
-- Inclui a solução aprovada Alternativa B1 (trigger BEFORE DELETE ON "Content")
-- para compatibilizar Collection.coverContentId (onDelete: SetNull) com o
-- CHECK Collection_cover_and_kind_check preservando o schema v7 intacto.
--
-- Após aprovação humana:
--   1. Gerar o DDL base sem aplicar:
--      npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
--   2. Anexar este arquivo ao final do `migration.sql` gerado.
--   3. Aplicar via `prisma migrate deploy` e executar `prisma generate`
--      (NUNCA rodar `prisma migrate dev` sem `--create-only` após anexar este
--      SQL, pois o diff do shadow database tentaria derrubar os 9 índices
--      manuais e o NOT NULL dos 4 arrays).
--
-- Pré-requisito de execução: rodar imediatamente após o DDL gerado pelo Prisma
-- 6.19.3 (tabelas, enums, PKs, FKs e índices B-tree já criados na mesma migration).
-- ============================================================================

-- 1. Garantir NOT NULL nos 4 arrays TEXT[]
--    (Prisma 6.19.3 gera DEFAULT ARRAY[]::TEXT[] sem NOT NULL no DDL PostgreSQL)
ALTER TABLE "Content" ALTER COLUMN "originCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredLanguages" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "externalRatingSources" SET NOT NULL;

-- 2. CHECK constraints de notas (1..5 ou NULL; nunca 0 — RF031, RN004) e intervalos
ALTER TABLE "UserContent"
  ADD CONSTRAINT "UserContent_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_interval_check"
  CHECK (
    ("startedAt" IS NULL OR "endedAt" IS NULL OR "endedAt" >= "startedAt") AND
    ("status" <> 'OPEN' OR "endedAt" IS NULL)
  );

ALTER TABLE "UserEpisodeProgress"
  ADD CONSTRAINT "UserEpisodeProgress_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "UserSeasonRating"
  ADD CONSTRAINT "UserSeasonRating_rating_check"
  CHECK ("rating" >= 1 AND "rating" <= 5);

ALTER TABLE "Activity"
  ADD CONSTRAINT "Activity_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

-- 3. CHECK constraints da escala numérica brasileira (S3 / N7: 0=L, 10, 12, 14, 16, 18 ou NULL)
ALTER TABLE "Content"
  ADD CONSTRAINT "Content_effectiveBrAge_check"
  CHECK ("effectiveBrAge" IS NULL OR "effectiveBrAge" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "ContentCertification"
  ADD CONSTRAINT "ContentCertification_brEquivalentAge_check"
  CHECK ("brEquivalentAge" IS NULL OR "brEquivalentAge" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_maxCertificationMovie_check"
  CHECK ("maxCertificationMovie" IS NULL OR "maxCertificationMovie" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_maxCertificationSeries_check"
  CHECK ("maxCertificationSeries" IS NULL OR "maxCertificationSeries" IN (0, 10, 12, 14, 16, 18));

-- 4. Integridade de episódios, bloqueios, coleções, configurações e recomendações
ALTER TABLE "UserEpisodeProgress"
  ADD CONSTRAINT "UserEpisodeProgress_watched_requires_date_check"
  CHECK ("watched" = false OR "watchedAt" IS NOT NULL);

ALTER TABLE "BlockedEntity"
  ADD CONSTRAINT "BlockedEntity_single_target_check"
  CHECK (
    (
      ("target" = 'CONTENT' AND "contentId" IS NOT NULL AND "personId" IS NULL AND "franchiseId" IS NULL) OR
      ("target" = 'PERSON' AND "personId" IS NOT NULL AND "contentId" IS NULL AND "franchiseId" IS NULL) OR
      ("target" = 'FRANCHISE' AND "franchiseId" IS NOT NULL AND "contentId" IS NULL AND "personId" IS NULL)
    )
  );

-- Este CHECK permanece estrito para qualquer INSERT/UPDATE em "Collection".
-- A compatibilidade com Collection.coverContentId (onDelete: SetNull no schema_v7) durante
-- um eventual DELETE em "Content" é garantida atomicamente na mesma transação pela trigger
-- idempotente "Content_reset_collection_poster_cover_trg" (Seção 9 — Alternativa B1), que
-- redefine apenas as coleções com coverMode = 'POSTER' para 'AUTO' e limpa coverContentId.
ALTER TABLE "Collection"
  ADD CONSTRAINT "Collection_cover_and_kind_check"
  CHECK (
    ("coverMode" <> 'POSTER' OR "coverContentId" IS NOT NULL) AND
    ("coverMode" <> 'CUSTOM' OR ("coverImageKey" IS NOT NULL AND btrim("coverImageKey") <> '')) AND
    (
      ("kind" = 'SMART' AND "smartCriteria" IS NOT NULL) OR
      ("kind" = 'MANUAL' AND "smartCriteria" IS NULL)
    )
  );

-- Nota PostgreSQL: em DOUBLE PRECISION, comparações >= 0 AND <= 10 (e <= 100) também
-- rejeitam 'NaN', '+Infinity' e '-Infinity' (em PG, NaN > +Infinity > finito > -Infinity).
ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_ranges_check"
  CHECK (
    "skipReappearDays" >= 1 AND
    ("abandonAfterDays" IS NULL OR "abandonAfterDays" >= 1) AND
    ("minExternalRating" IS NULL OR ("minExternalRating" >= 0 AND "minExternalRating" <= 10))
  );

ALTER TABLE "Recommendation"
  ADD CONSTRAINT "Recommendation_score_range_check"
  CHECK ("score" >= 0 AND "score" <= 100);

-- 5. Invariantes do Modo Coop (RF153, RF157, RF161, RF163, RF167)
ALTER TABLE "CoopRoom"
  ADD CONSTRAINT "CoopRoom_status_closedAt_check"
  CHECK (
    ("status" = 'OPEN' AND "closedAt" IS NULL) OR
    ("status" = 'CLOSED' AND "closedAt" IS NOT NULL)
  );

-- Nota: não amarra userId IS NULL a anonymizedAt IS NOT NULL para evitar conflito durante
-- DELETE em User (ON DELETE SET NULL), mas exige alias não vazio sempre que anonimizado.
ALTER TABLE "CoopParticipant"
  ADD CONSTRAINT "CoopParticipant_anonymized_alias_check"
  CHECK ("anonymizedAt" IS NULL OR ("alias" IS NOT NULL AND btrim("alias") <> ''));

ALTER TABLE "CoopRound"
  ADD CONSTRAINT "CoopRound_quorum_check"
  CHECK (
    "number" >= 1 AND
    "participantCount" >= 2 AND
    "requiredVotes" = ((3 * "participantCount") + 3) / 4 AND
    "targetMatches" >= 1 AND
    "matchCount" >= 0 AND
    (
      ("status" = 'ACTIVE' AND "endedAt" IS NULL AND "endReason" IS NULL) OR
      ("status" = 'FINISHED' AND "endedAt" IS NOT NULL AND "endReason" IS NOT NULL)
    ) AND
    (
      "endReason" IS NULL OR
      ("endReason" = 'TARGET_REACHED' AND "matchCount" >= "targetMatches") OR
      ("endReason" <> 'TARGET_REACHED' AND "matchCount" < "targetMatches")
    ) AND
    (
      "status" = 'FINISHED' OR
      ("chosenContentId" IS NULL AND "chosenMethod" IS NULL AND "chosenAt" IS NULL)
    )
  );

ALTER TABLE "CoopRoundContent"
  ADD CONSTRAINT "CoopRoundContent_counters_check"
  CHECK ("position" >= 0 AND "likeCount" >= 0);

-- 6. Índices únicos parciais
--    (Não suportados no PSL do Prisma 6.19.3 — revisar drift via --create-only em migrations futuras)
CREATE UNIQUE INDEX "TasteProfile_userId_general_unique"
  ON "TasteProfile"("userId")
  WHERE "kind" = 'GENERAL';

CREATE UNIQUE INDEX "CoopRound_roomId_active_unique"
  ON "CoopRound"("roomId")
  WHERE "status" = 'ACTIVE';

-- 7. Busca textual — Opção A + T11 + Revisão 6.2
--    Detecção independente dos schemas de unaccent e pg_trgm, verificação fail-fast de
--    dicionário, função, opclass GIN e operadores (% / <% / %>), wrapper IMMUTABLE seguro
--    (SET search_path = '', SECURITY INVOKER) e criação dos 5 índices GIN trigram.
DO $$
DECLARE
  v_unaccent_schema text;
  v_trgm_schema text;
  v_has_dict boolean;
  v_has_unaccent_fn boolean;
  v_has_opclass boolean;
  v_has_op_sim boolean;
  v_has_op_wsim boolean;
  v_has_op_wsim_comm boolean;
  v_sanity text;
  v_sanity_upper text;
BEGIN
  -- 7.1 Detectar ou instalar unaccent (extensão trusted no PostgreSQL 15+)
  SELECT n.nspname INTO v_unaccent_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'unaccent';

  IF v_unaccent_schema IS NULL THEN
    CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
    SELECT n.nspname INTO v_unaccent_schema
    FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'unaccent';
  END IF;

  IF v_unaccent_schema IS NULL THEN
    RAISE EXCEPTION 'Extensão unaccent não encontrada após tentativa de instalação.';
  END IF;

  -- 7.2 Detectar ou instalar pg_trgm (extensão trusted no PostgreSQL 15+)
  SELECT n.nspname INTO v_trgm_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  IF v_trgm_schema IS NULL THEN
    CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
    SELECT n.nspname INTO v_trgm_schema
    FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm';
  END IF;

  IF v_trgm_schema IS NULL THEN
    RAISE EXCEPTION 'Extensão pg_trgm não encontrada após tentativa de instalação.';
  END IF;

  -- 7.3 Fail-fast: dicionário <v_unaccent_schema>.unaccent
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_ts_dict d
    JOIN pg_catalog.pg_namespace n ON n.oid = d.dictnamespace
    WHERE n.nspname = v_unaccent_schema AND d.dictname = 'unaccent'
  ) INTO v_has_dict;

  IF NOT v_has_dict THEN
    RAISE EXCEPTION 'Dicionário %.unaccent não encontrado em pg_ts_dict.', v_unaccent_schema;
  END IF;

  -- 7.4 Fail-fast: função <v_unaccent_schema>.unaccent(regdictionary, text) -> text
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = v_unaccent_schema
      AND p.proname = 'unaccent'
      AND p.prokind = 'f'
      AND p.pronargs = 2
      AND p.prorettype = 'pg_catalog.text'::regtype
      AND p.proargtypes[0] = 'pg_catalog.regdictionary'::regtype
      AND p.proargtypes[1] = 'pg_catalog.text'::regtype
  ) INTO v_has_unaccent_fn;

  IF NOT v_has_unaccent_fn THEN
    RAISE EXCEPTION 'Função %.unaccent(regdictionary, text) não encontrada em pg_proc.', v_unaccent_schema;
  END IF;

  -- 7.5 Fail-fast: opclass <v_trgm_schema>.gin_trgm_ops para método GIN e tipo text
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_opclass oc
    JOIN pg_catalog.pg_namespace n ON n.oid = oc.opcnamespace
    JOIN pg_catalog.pg_am am ON am.oid = oc.opcmethod
    WHERE n.nspname = v_trgm_schema
      AND oc.opcname = 'gin_trgm_ops'
      AND am.amname = 'gin'
      AND oc.opcintype = 'pg_catalog.text'::regtype
  ) INTO v_has_opclass;

  IF NOT v_has_opclass THEN
    RAISE EXCEPTION 'Classe de operadores GIN %.gin_trgm_ops (text) não encontrada em pg_opclass.', v_trgm_schema;
  END IF;

  -- 7.6 Fail-fast: operadores trigram %, <% e %> (text, text) no schema detectado
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '%'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_sim;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '<%'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_wsim;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '%>'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_wsim_comm;

  IF NOT (v_has_op_sim AND v_has_op_wsim AND v_has_op_wsim_comm) THEN
    RAISE EXCEPTION 'Operadores trigram %%, <%% ou %%> (text, text) ausentes no schema %.', v_trgm_schema;
  END IF;

  -- 7.7 Criar wrapper IMMUTABLE seguro (sem inlining, search_path vazio, SECURITY INVOKER)
  EXECUTE format(
    $f$
      CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE PARALLEL SAFE STRICT
      SECURITY INVOKER
      SET search_path = ''
      AS $inner$
        SELECT %I.unaccent(%L::pg_catalog.regdictionary, $1);
      $inner$;
    $f$,
    v_unaccent_schema,
    format('%I.unaccent', v_unaccent_schema)
  );

  -- 7.8 Smoke tests (IS DISTINCT FROM evita bypass silencioso por NULL)
  SELECT public.immutable_unaccent('ação') INTO v_sanity;
  IF v_sanity IS DISTINCT FROM 'acao' THEN
    RAISE EXCEPTION 'Falha no smoke test de public.immutable_unaccent(''ação''): esperado ''acao'', obtido %', v_sanity;
  END IF;

  SELECT public.immutable_unaccent('ÁÉÍÓÚÇ') INTO v_sanity_upper;
  IF v_sanity_upper IS DISTINCT FROM 'AEIOUC' THEN
    RAISE EXCEPTION 'Falha no smoke test de public.immutable_unaccent(''ÁÉÍÓÚÇ''): esperado ''AEIOUC'', obtido %', v_sanity_upper;
  END IF;

  IF public.immutable_unaccent(NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Falha no smoke test STRICT de public.immutable_unaccent(NULL): esperado NULL.';
  END IF;

  -- 7.9 5 índices GIN trigram (todas as 5 colunas são TEXT NOT NULL)
  EXECUTE format(
    'CREATE INDEX "Content_originalTitle_trgm_idx" ON "Content" USING GIN (public.immutable_unaccent(lower("originalTitle")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "ContentTranslation_title_trgm_idx" ON "ContentTranslation" USING GIN (public.immutable_unaccent(lower("title")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Person_name_trgm_idx" ON "Person" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Franchise_name_trgm_idx" ON "Franchise" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Keyword_name_trgm_idx" ON "Keyword" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
END $$;

COMMENT ON FUNCTION public.immutable_unaccent(text)
  IS 'Wrapper IMMUTABLE seguro para unaccent(regdictionary, text) usado em índices funcionais GIN. Requer REINDEX INDEX CONCURRENTLY fora de transação após mudanças no dicionário unaccent ou upgrade major/collation do PostgreSQL.';

-- 8. Índices funcionais GIN to_tsvector('pg_catalog.simple'::regconfig, ...) — Opção A + T11
--    ContentTranslation.overview é NULLABLE -> usa coalesce("overview", '') (consultas DEVEM usar a mesma expressão).
--    DiaryEntry.body é NOT NULL -> dispensa coalesce redundante, permitindo que consultas naturais
--    com to_tsvector('simple', public.immutable_unaccent("body")) utilizem o índice GIN.
CREATE INDEX "ContentTranslation_overview_fts_idx"
  ON "ContentTranslation"
  USING GIN (to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce("overview", ''))));

CREATE INDEX "DiaryEntry_body_fts_idx"
  ON "DiaryEntry"
  USING GIN (to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent("body")));

-- 9. Trigger Alternativa B1 — Retorno automático de capa POSTER -> AUTO em Collection (RF059)
--    Justificativa individual: schema_v7.prisma mantém Collection.coverContentId com
--    onDelete: SetNull e Collection_cover_and_kind_check exige coverContentId NOT NULL
--    quando coverMode = 'POSTER'. Como o gatilho interno RI_FKey_setnull_del do PostgreSQL
--    roda em AFTER DELETE, esta trigger BEFORE DELETE redefine coverMode = 'AUTO' e limpa
--    coverContentId atomicamente na mesma transação apenas para linhas com coverMode = 'POSTER'
--    e coverContentId = OLD.id, sem afetar outros modos de capa e sofrendo rollback automático
--    caso outra FK ON DELETE RESTRICT aborte a exclusão de Content.
CREATE OR REPLACE FUNCTION public.reset_collection_poster_cover_on_content_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  UPDATE public."Collection"
  SET
    "coverMode" = 'AUTO'::public."CoverMode",
    "coverContentId" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE "coverContentId" = OLD."id"
    AND "coverMode" = 'POSTER'::public."CoverMode";

  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.reset_collection_poster_cover_on_content_delete()
  IS 'Alternativa B1 (RF059): antes de DELETE em Content, redefine para AUTO e limpa coverContentId apenas nas coleções com coverMode = POSTER vinculadas ao conteúdo removido, mantendo Collection_cover_and_kind_check íntegro.';

DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON "Content";
CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
  BEFORE DELETE ON "Content"
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();

COMMENT ON TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content"
  IS 'Garante compatibilidade entre Collection.coverContentId (ON DELETE SET NULL) e Collection_cover_and_kind_check na mesma transação do DELETE.';

-- ATENÇÃO OPERACIONAL: Caso o dicionário unaccent seja alterado, haja upgrade major do PostgreSQL
-- ou atualização de collation da libc (glibc)/ICU do sistema operacional (que também afeta lower()
-- nos 5 índices trigram), executar REINDEX INDEX CONCURRENTLY para cada um dos 7 índices GIN acima
-- FORA de transação (autocommit).

