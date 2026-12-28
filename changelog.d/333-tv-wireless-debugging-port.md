- **TVs paired over Wireless debugging keep their link (#333):** a Chromecast
  with Google TV or Google TV Streamer takes a new Wireless debugging port at
  every restart, so Homeframe lost it ("Connection refused") and updates,
  the phone remote and turning it off stopped working. Homeframe now tries
  network debugging on 5555, then finds the TV's new port by itself, switches
  it to 5555 so a Wi-Fi drop keeps it, and remembers it. Diagnose now says
  when Homeframe can't reach a TV over ADB and what to do, and a TV's page
  has Connect again (under Install and manage) to pair it again.
