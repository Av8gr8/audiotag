# AudioTag

A tag editor for music and audiobooks. It runs in Chrome on Android and edits files directly in a folder you choose.

## Put it on your phone

1. Open https://av8gr8.github.io/audiotag/ in Chrome on Android.
2. Open Chrome's menu and choose "Add to Home screen", then "Install".

## Good to know

- Use Chrome 132 or later. Samsung Internet and Firefox can only give you edited copies.
- Android does not allow a web app to open the whole Download folder or the top level of storage. Use a folder such as Music or Audiobooks.
- Try it on a copy of a few files first.
- Your files never leave the phone. "Find details" sends only the title and artist or author to MusicBrainz or Apple (songs) or Apple and Open Library (audiobooks).
- Labels are saved inside each file, in a tag called `USERLABELS`.
- Audiobooks: author is saved as artist and album artist, narrator as composer and `NARRATOR`, series as `SERIES` and `SERIES-PART`.

## Changing it

After changing any file, raise the version number at the top of `sw.js`. Otherwise phones keep the old copy.

Tags are read and written by TagLib through taglib-wasm. Licences are in `LICENSES.txt`.
