"""Internet time (#345): a kid's devices paused at the router, through the
router integrations Home Assistant already has, counted against the kid's
internet minutes in the shared allowance ledger (allowance/, kind "internet").

- `model.py` — a network device: whose it is, what says it is online, and
  how the house's router blocks it (a switch that blocks when off, one that
  blocks when on, a script, or nothing: counted only).
- `routers.py` — which router integration an entity is from, and the
  router's devices offered in the admin.
- `service.py` — counting, the heads-up, pausing and resuming, and keeping
  each device blocked or not as the kid's day says.

Opt-in (`internet_time`, features/registry.yaml): nothing is blocked, or
counted, until a person switches it on.
"""
