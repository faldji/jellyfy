/**
 * Jellyfin 12.4.0 music-client types.
 * Field names are camelCase (OpenAPI CamelCase profile + client normalizer).
 * Enums we send match the stable spec. Item bodies stay the music subset of BaseItemDto.
 * Source: https://api.jellyfin.org/openapi/jellyfin-openapi-stable.json
 */

export type BaseItemKind =
  | 'AggregateFolder'
  | 'Audio'
  | 'AudioBook'
  | 'BasePluginFolder'
  | 'Book'
  | 'BoxSet'
  | 'Channel'
  | 'ChannelFolderItem'
  | 'CollectionFolder'
  | 'Episode'
  | 'Folder'
  | 'Genre'
  | 'ManualPlaylistsFolder'
  | 'Movie'
  | 'LiveTvChannel'
  | 'LiveTvProgram'
  | 'MusicAlbum'
  | 'MusicArtist'
  | 'MusicGenre'
  | 'MusicVideo'
  | 'Person'
  | 'Photo'
  | 'PhotoAlbum'
  | 'Playlist'
  | 'PlaylistsFolder'
  | 'Program'
  | 'Recording'
  | 'Season'
  | 'Series'
  | 'Studio'
  | 'Trailer'
  | 'TvChannel'
  | 'TvProgram'
  | 'UserRootFolder'
  | 'UserView'
  | 'Video'
  | 'Year';

export type MediaType = 'Unknown' | 'Video' | 'Audio' | 'Photo' | 'Book';

export type CollectionType =
  | 'unknown'
  | 'movies'
  | 'tvshows'
  | 'music'
  | 'musicvideos'
  | 'trailers'
  | 'homevideos'
  | 'boxsets'
  | 'books'
  | 'photos'
  | 'livetv'
  | 'playlists'
  | 'folders';

export type ImageType =
  | 'Primary'
  | 'Art'
  | 'Backdrop'
  | 'Banner'
  | 'Logo'
  | 'Thumb'
  | 'Disc'
  | 'Box'
  | 'Screenshot'
  | 'Menu'
  | 'Chapter'
  | 'BoxRear'
  | 'Profile';

export type ItemSortBy =
  | 'Default'
  | 'AiredEpisodeOrder'
  | 'Album'
  | 'AlbumArtist'
  | 'Artist'
  | 'DateCreated'
  | 'OfficialRating'
  | 'DatePlayed'
  | 'PremiereDate'
  | 'StartDate'
  | 'SortName'
  | 'Name'
  | 'Random'
  | 'Runtime'
  | 'CommunityRating'
  | 'ProductionYear'
  | 'PlayCount'
  | 'CriticRating'
  | 'IsFolder'
  | 'IsUnplayed'
  | 'IsPlayed'
  | 'SeriesSortName'
  | 'VideoBitRate'
  | 'AirTime'
  | 'Studio'
  | 'IsFavoriteOrLiked'
  | 'DateLastContentAdded'
  | 'SeriesDatePlayed'
  | 'ParentIndexNumber'
  | 'IndexNumber';

export type ItemFilter =
  | 'IsFolder'
  | 'IsNotFolder'
  | 'IsUnplayed'
  | 'IsPlayed'
  | 'IsFavorite'
  | 'IsResumable'
  | 'Likes'
  | 'Dislikes'
  | 'IsFavoriteOrLikes';

export type ItemFields =
  | 'AirTime'
  | 'CanDelete'
  | 'CanDownload'
  | 'ChannelInfo'
  | 'Chapters'
  | 'Trickplay'
  | 'ChildCount'
  | 'CumulativeRunTimeTicks'
  | 'CustomRating'
  | 'DateCreated'
  | 'DateLastMediaAdded'
  | 'DisplayPreferencesId'
  | 'Etag'
  | 'ExternalUrls'
  | 'Genres'
  | 'ItemCounts'
  | 'MediaSourceCount'
  | 'MediaSources'
  | 'OriginalTitle'
  | 'Overview'
  | 'ParentId'
  | 'Path'
  | 'People'
  | 'PlayAccess'
  | 'ProductionLocations'
  | 'ProviderIds'
  | 'PrimaryImageAspectRatio'
  | 'RecursiveItemCount'
  | 'Settings'
  | 'SeriesStudio'
  | 'SortName'
  | 'SpecialEpisodeNumbers'
  | 'Studios'
  | 'Taglines'
  | 'Tags'
  | 'RemoteTrailers'
  | 'MediaStreams'
  | 'SeasonUserData'
  | 'DateLastRefreshed'
  | 'DateLastSaved'
  | 'RefreshState'
  | 'ChannelImage'
  | 'EnableMediaSourceDisplay'
  | 'Width'
  | 'Height'
  | 'ExtraIds'
  | 'LocalTrailerCount'
  | 'IsHD'
  | 'SpecialFeatureCount';

export type SortOrder = 'Ascending' | 'Descending';
export type PlayMethod = 'Transcode' | 'DirectStream' | 'DirectPlay';
export type RepeatMode = 'RepeatNone' | 'RepeatAll' | 'RepeatOne';
export type PlaybackOrder = 'Default' | 'Shuffle';

export type NameGuidPair = {
  name?: string;
  id?: string;
};

export type UserItemData = {
  rating?: number | null;
  playedPercentage?: number | null;
  unplayedItemCount?: number;
  playbackPositionTicks?: number;
  playCount?: number;
  isFavorite?: boolean;
  likes?: boolean | null;
  lastPlayedDate?: string | null;
  played?: boolean;
  key: string;
  itemId?: string;
};

/** Set by the app, not Jellyfin: the Smart Recommendations request that produced this item. */
export type SrRef = { requestId: string; position: number; at: number };

export type BaseItem = {
  srRef?: SrRef;
  name?: string;
  originalTitle?: string;
  serverId?: string;
  id: string;
  etag?: string;
  playlistItemId?: string;
  dateCreated?: string;
  dateLastMediaAdded?: string;
  canDelete?: boolean;
  canDownload?: boolean;
  hasLyrics?: boolean;
  container?: string;
  sortName?: string;
  premiereDate?: string;
  overview?: string;
  genres?: string[];
  communityRating?: number;
  cumulativeRunTimeTicks?: number;
  runTimeTicks?: number;
  productionYear?: number;
  indexNumber?: number;
  parentIndexNumber?: number;
  isFolder?: boolean;
  parentId?: string;
  type?: BaseItemKind;
  genreItems?: NameGuidPair[];
  userData?: UserItemData;
  recursiveItemCount?: number;
  childCount?: number;
  artists?: string[];
  artistItems?: NameGuidPair[];
  album?: string;
  collectionType?: CollectionType;
  albumId?: string;
  albumPrimaryImageTag?: string;
  albumArtist?: string;
  albumArtists?: NameGuidPair[];
  imageTags?: Partial<Record<ImageType, string>>;
  backdropImageTags?: string[];
  imageBlurHashes?: Partial<Record<ImageType, Record<string, string>>>;
  mediaType?: MediaType;
  songCount?: number;
  albumCount?: number;
  artistCount?: number;
  normalizationGain?: number;
  albumNormalizationGain?: number;
  tags?: string[];
  originalLanguage?: string;
};

export type QueryResult<T = BaseItem> = {
  items?: T[];
  totalRecordCount?: number;
  startIndex?: number;
};

export type PublicSystemInfo = {
  localAddress?: string;
  serverName?: string;
  version?: string;
  productName?: string;
  operatingSystem?: string;
  id?: string;
  startupWizardCompleted?: boolean;
};

export type UserDto = {
  name?: string;
  serverId?: string;
  serverName?: string;
  id: string;
  primaryImageTag?: string;
  hasPassword?: boolean;
  hasConfiguredPassword?: boolean;
  hasConfiguredEasyPassword?: boolean;
  enableAutoLogin?: boolean;
  lastLoginDate?: string;
  lastActivityDate?: string;
  primaryImageAspectRatio?: number;
};

export type QueueItem = {
  id?: string;
  playlistItemId?: string;
};

export type PlayerStateInfo = {
  positionTicks?: number | null;
  canSeek?: boolean;
  isPaused?: boolean;
  isMuted?: boolean;
  volumeLevel?: number | null;
  playMethod?: PlayMethod | null;
  repeatMode?: RepeatMode;
  playbackOrder?: PlaybackOrder;
  audioStreamIndex?: number | null;
  subtitleStreamIndex?: number | null;
  mediaSourceId?: string | null;
  liveStreamId?: string | null;
};

/** GET /Sessions item (OpenAPI SessionInfoDto). */
export type SessionInfo = {
  id?: string;
  userId?: string;
  userName?: string;
  client?: string;
  deviceName?: string;
  deviceId?: string;
  applicationVersion?: string;
  serverId?: string;
  playState?: PlayerStateInfo | null;
  nowPlayingItem?: BaseItem | null;
  lastActivityDate?: string;
  lastPlaybackCheckIn?: string;
  lastPausedDate?: string | null;
  isActive?: boolean;
  supportsMediaControl?: boolean;
  supportsRemoteControl?: boolean;
  supportedCommands?: string[] | null;
  nowPlayingQueue?: QueueItem[] | null;
  playlistItemId?: string | null;
  deviceType?: string;
  hasCustomDeviceName?: boolean;
  remoteEndPoint?: string;
  userPrimaryImageTag?: string;
};

export type PlaystateCommand =
  | 'Stop'
  | 'Pause'
  | 'Unpause'
  | 'NextTrack'
  | 'PreviousTrack'
  | 'Seek'
  | 'Rewind'
  | 'FastForward'
  | 'PlayPause';

/** POST /Sessions/{sessionId}/Playing query. Jellyfin 12.4 takes this on the query string. */
export type PlayCommand = 'PlayNow' | 'PlayNext' | 'PlayLast' | 'PlayInstantMix' | 'PlayShuffle';

export type AuthenticationResult = {
  user?: UserDto;
  sessionInfo?: SessionInfo;
  accessToken?: string;
  serverId?: string;
};

/** POST /Users/AuthenticateByName. PascalCase: Jellyfin binds this body that way. */
export type AuthenticateUserByName = {
  Username: string;
  Pw: string;
};

export type LyricLineCue = {
  position?: number;
  endPosition?: number;
  start?: number;
  end?: number;
};

export type LyricLine = {
  text?: string;
  start?: number;
  cues?: LyricLineCue[];
};

export type LyricMetadata = {
  artist?: string;
  album?: string;
  title?: string;
  author?: string;
  length?: number;
  by?: string;
  offset?: number;
  creator?: string;
  version?: string;
  isSynced?: boolean;
};

export type LyricDto = {
  metadata?: LyricMetadata;
  lyrics?: LyricLine[];
};

export type PlaybackStartInfo = {
  canSeek?: boolean;
  itemId?: string;
  sessionId?: string;
  isPaused?: boolean;
  isMuted?: boolean;
  positionTicks?: number;
  volumeLevel?: number;
  playMethod?: PlayMethod;
  playSessionId?: string;
  repeatMode?: RepeatMode;
  playbackOrder?: PlaybackOrder;
  nowPlayingQueue?: QueueItem[];
  mediaSourceId?: string;
  audioStreamIndex?: number;
  subtitleStreamIndex?: number;
  playbackStartTimeTicks?: number;
  brightness?: number;
  aspectRatio?: string;
  liveStreamId?: string;
  playlistItemId?: string;
};

/** 12.4 progress uses the same fields as playback start. */
export type PlaybackProgressInfo = PlaybackStartInfo;

export type PlaybackStopInfo = {
  itemId?: string;
  sessionId?: string;
  mediaSourceId?: string;
  positionTicks?: number;
  liveStreamId?: string;
  playSessionId?: string;
  failed?: boolean;
  nextMediaType?: string;
  playlistItemId?: string;
  nowPlayingQueue?: QueueItem[];
};

export type PlaylistCreationResult = {
  id?: string;
};

/** POST /Playlists body. PascalCase: Jellyfin binds this DTO that way. */
export type CreatePlaylistDto = {
  Name: string;
  Ids?: string[];
  UserId?: string;
  MediaType?: MediaType;
  Users?: string[];
  IsPublic?: boolean;
};

/** POST /Playlists/{id} body. Same PascalCase binding as create. */
export type UpdatePlaylistDto = {
  Name?: string;
  Ids?: string[];
  Users?: string[];
  IsPublic?: boolean;
};

export const MUSIC_ITEM_FIELDS: ItemFields[] = [
  'CanDelete',
  'CanDownload',
  'ChildCount',
  'CumulativeRunTimeTicks',
  'DateCreated',
  'Genres',
  'Overview',
  'ParentId',
  'PrimaryImageAspectRatio',
  'RecursiveItemCount',
  'SortName',
];

export type ItemQuery = {
  userId?: string;
  startIndex?: number;
  limit?: number;
  recursive?: boolean;
  searchTerm?: string;
  sortOrder?: SortOrder | SortOrder[];
  parentId?: string;
  fields?: ItemFields[];
  excludeItemTypes?: BaseItemKind[];
  includeItemTypes?: BaseItemKind[];
  filters?: ItemFilter[];
  isFavorite?: boolean;
  mediaTypes?: MediaType[];
  sortBy?: ItemSortBy[];
  genres?: string[];
  enableUserData?: boolean;
  imageTypeLimit?: number;
  enableImageTypes?: ImageType[];
  artistIds?: string[];
  albumArtistIds?: string[];
  contributingArtistIds?: string[];
  albumIds?: string[];
  ids?: string[];
  genreIds?: string[];
  enableTotalRecordCount?: boolean;
  enableImages?: boolean;
  nameStartsWith?: string;
};

export type StreamQuality = 'low' | 'normal' | 'high' | 'original';

export const STREAM_BITRATES: Record<Exclude<StreamQuality, 'original'>, number> = {
  low: 96_000,
  normal: 192_000,
  high: 320_000,
};
