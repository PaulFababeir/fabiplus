import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

import { IPC, type RendererApi } from '../shared/ipc.js';
import type {
  RendererConfig,
  EnrichmentProgress,
  EnrichmentSummary,
  LibraryCatalog,
  Profile,
  ProfileState,
  PrepareResult,
  ReviewCandidate,
  SubtitleFile,
  SubtitleOption,
  UpdateStatus,
  VideoColourInfo
} from '../shared/types.js';

/**
 * The renderer gets exactly this surface and nothing else — no `fs`, no raw
 * `ipcRenderer`. Every path that reaches the disk is validated in main.
 */
const api: RendererApi = {
  getConfig: () => ipcRenderer.invoke(IPC.configGet) as Promise<RendererConfig>,
  setTmdbKey: (key) => ipcRenderer.invoke(IPC.configSetTmdbKey, key) as Promise<RendererConfig>,
  setLastProfile: (id) => ipcRenderer.invoke(IPC.configSetLastProfile, id) as Promise<RendererConfig>,
  setTranslucent: (enabled) =>
    ipcRenderer.invoke(IPC.configSetTranslucent, enabled) as Promise<RendererConfig>,
  setVideoBrightness: (value) =>
    ipcRenderer.invoke(IPC.configSetVideoBrightness, value) as Promise<RendererConfig>,

  getLibrary: () => ipcRenderer.invoke(IPC.libraryGet) as Promise<LibraryCatalog>,
  scanLibrary: () => ipcRenderer.invoke(IPC.libraryScan) as Promise<LibraryCatalog>,
  enrichLibrary: (force) =>
    ipcRenderer.invoke(IPC.libraryEnrich, force) as Promise<EnrichmentSummary>,
  fetchNewLibrary: () => ipcRenderer.invoke(IPC.libraryFetchNew) as Promise<EnrichmentSummary>,
  rematch: (movieId, remoteId) =>
    ipcRenderer.invoke(IPC.libraryRematch, movieId, remoteId) as Promise<LibraryCatalog>,
  ensureBackdropFull: (movieId, index) =>
    ipcRenderer.invoke(IPC.libraryBackdropFull, movieId, index) as Promise<LibraryCatalog>,
  searchProvider: (query, year, kind) =>
    ipcRenderer.invoke(IPC.librarySearchProvider, query, year, kind) as Promise<ReviewCandidate[]>,
  loadSubtitle: (path) => ipcRenderer.invoke(IPC.subtitleLoad, path) as Promise<string | null>,
  embeddedSubtitles: (path) =>
    ipcRenderer.invoke(IPC.subtitleEmbedded, path) as Promise<SubtitleFile[]>,
  findSubtitlesOnline: (videoPath) =>
    ipcRenderer.invoke(IPC.subtitleFind, videoPath) as Promise<SubtitleOption[]>,
  downloadSubtitle: (videoPath, path, language) =>
    ipcRenderer.invoke(
      IPC.subtitleDownload,
      videoPath,
      path,
      language
    ) as Promise<SubtitleFile[]>,
  prepareVideo: (path) => ipcRenderer.invoke(IPC.videoPrepare, path) as Promise<PrepareResult>,
  prewarmVideo: (path) => ipcRenderer.invoke(IPC.videoPrewarm, path) as Promise<void>,
  probeVideoColour: (path) =>
    ipcRenderer.invoke(IPC.videoColour, path) as Promise<VideoColourInfo>,

  getAppVersion: () => ipcRenderer.invoke(IPC.appVersion) as Promise<string>,
  openLetterboxd: (tmdbId) => ipcRenderer.invoke(IPC.openLetterboxd, tmdbId) as Promise<void>,
  revealInFolder: (itemId, episodeId) =>
    ipcRenderer.invoke(IPC.revealInFolder, itemId, episodeId) as Promise<boolean>,
  rescanSubtitles: (folderPath) =>
    ipcRenderer.invoke(IPC.subtitleRescan, folderPath) as Promise<SubtitleFile[]>,
  setMovieRoots: (roots) =>
    ipcRenderer.invoke(IPC.configSetMovieRoots, roots) as Promise<RendererConfig>,
  setSeriesRoots: (roots) =>
    ipcRenderer.invoke(IPC.configSetSeriesRoots, roots) as Promise<RendererConfig>,
  pickFolder: () => ipcRenderer.invoke(IPC.configPickFolder) as Promise<string | null>,
  setDiscordActivity: (activity) =>
    ipcRenderer.invoke(IPC.discordSet, activity) as Promise<string | null>,
  setDiscordConfig: (enabled, appId) =>
    ipcRenderer.invoke(IPC.configSetDiscord, enabled, appId) as Promise<RendererConfig>,
  checkForUpdate: () => ipcRenderer.invoke(IPC.updateCheck) as Promise<UpdateStatus>,
  downloadUpdate: () => ipcRenderer.invoke(IPC.updateDownload) as Promise<UpdateStatus>,

  onPrepareProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, fraction: number): void => listener(fraction);
    ipcRenderer.on(IPC.videoPrepareProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC.videoPrepareProgress, handler);
    };
  },
  onEnrichProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: EnrichmentProgress): void =>
      listener(progress);
    ipcRenderer.on(IPC.libraryEnrichProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC.libraryEnrichProgress, handler);
    };
  },

  listProfiles: () => ipcRenderer.invoke(IPC.profilesList) as Promise<Profile[]>,
  createProfile: (name) => ipcRenderer.invoke(IPC.profileCreate, name) as Promise<Profile[]>,
  deleteProfile: (id) => ipcRenderer.invoke(IPC.profileDelete, id) as Promise<Profile[]>,
  renameProfile: (id, name) =>
    ipcRenderer.invoke(IPC.profileRename, id, name) as Promise<Profile[]>,
  pickProfileAvatar: (id) => ipcRenderer.invoke(IPC.profileAvatarPick, id) as Promise<Profile[]>,
  clearProfileAvatar: (id) =>
    ipcRenderer.invoke(IPC.profileAvatarClear, id) as Promise<Profile[]>,
  getProfileState: (id) => ipcRenderer.invoke(IPC.profileStateGet, id) as Promise<ProfileState>,

  setWatchProgress: (profileId, movieId, positionSec, durationSec) =>
    ipcRenderer.invoke(
      IPC.watchSet,
      profileId,
      movieId,
      positionSec,
      durationSec
    ) as Promise<ProfileState>,
  clearWatchProgress: (profileId, movieId) =>
    ipcRenderer.invoke(IPC.watchClear, profileId, movieId) as Promise<ProfileState>,
  setWatchFinished: (profileId, movieId, finished) =>
    ipcRenderer.invoke(IPC.watchSetFinished, profileId, movieId, finished) as Promise<ProfileState>,
  setPosterChoice: (profileId, movieId, index) =>
    ipcRenderer.invoke(IPC.posterChoiceSet, profileId, movieId, index) as Promise<ProfileState>,
  setBackdropChoice: (profileId, movieId, index) =>
    ipcRenderer.invoke(IPC.backdropChoiceSet, profileId, movieId, index) as Promise<ProfileState>
};

contextBridge.exposeInMainWorld('api', api);
