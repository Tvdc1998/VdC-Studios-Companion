# VdC Studios Companion

A metadata companion app for Jellyfin. Built for the **VdC Studios** group.

## What it does

- Browse Jellyfin libraries and edit item metadata (title, artists, album, year, genres, overview, track/disc numbers).
- Search and apply metadata per track from several sources: MusicBrainz, Discogs, Apple Music, Deezer, and ArtistGrid.
- Search and save album cover art to the right album in Jellyfin.
- Manual entry mode for both track info and cover images.
- Identify and match movies, series, and music videos (including YouTube-based search).
- Manage images: posters, backdrops, and other artwork via an image editor and search.
- Request media through Seerr (Overseerr/Jellyseerr) integration.
- Fast, mobile-first UI with icon-based controls and two-column library grids.
- Manual update check against the GitHub releases page (download icon in the header).

## Tech stack

- Expo / React Native (TypeScript)
- Expo Router
- TanStack Query
- Jellyfin REST API

## Run locally

```bash
npm install
npx expo start
```

Android builds use `./gradlew assembleRelease` in the `android/` folder.

## Notes

- Android only.
- Requires a Jellyfin server and a user account.
- Discogs search needs your own free Discogs personal access token (stored on the device).

## Credits

Part of **VdC Studios**.