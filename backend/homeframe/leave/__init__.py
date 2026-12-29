"""Leave-by for calendar events (#349): "Leave in 10 min" for an event with a place.

- `model.py` — pure: which events are close enough to matter, who is going,
  when to leave and how loud to say it.
- `travel.py` — how long the drive is: a Home Assistant travel-time sensor
  the person already has, else an on-demand lookup through Home Assistant's
  Waze Travel Time service, cached and rate-limited.
- `service.py` — the provider (`leave_of(ctx)`): reads the household's
  calendars on its own clock, works out everyone's leave-by, answers the
  walls (`GET /api/leave/here`) and puts a chip on the TVs as it gets close.
- `words.py` — the TV chip's words in English, German and Arabic (the TV
  app's languages); the walls say theirs from the frontend catalogs.
"""
