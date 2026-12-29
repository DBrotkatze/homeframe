"""Jellyfin and Emby (#354): the TVs' library rows, search, Watch on TV and the
seasons from a media server that is not Plex.

The two share most of their REST API (they were one project until 2018). What
differs, the sign-in header and a few paths, is in `flavors.py`, and nothing
else in Homeframe names either one's API:

    flavors.py   Jellyfin's and Emby's differences, in one place
    client.py    the reads (and the one write: Mark watched) on either
    rows.py      the TV rows from what the server answered (pure)
    config.py    each server's address and user; its API key in the secret store
    service.py   the shared reader: rows every few minutes, artwork kept on disk
"""
