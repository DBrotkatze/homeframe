"""Rewards that unlock something (#344): minutes of a named kind a day.

One ledger every kind of screen time shares: TV time first (#344, enforced
by the TV app, tv/kid_time.py), console time (#341) and internet time (#345)
next. A kind is only a name here ("tv", "console", "internet"); what a kind
*does* when its time runs out is its own module's, never this package's.

- `model.py` — a person's daily minutes of a kind, "chores first", and the
  ledger's entries (minutes a reward, an override or an adjustment added).
- `store.py` — the setup, the days (seconds used, a grown-up opening the
  gate) and the ledger, in the config collection, so the backup has them.
- `service.py` — what a person has left of a kind today, using it, adding to
  it, and the gate; the people listening are told when any of it changes.

Money (#346) is not minutes: allowance wallets (chores/ `Wallet`) keep it.
"""
