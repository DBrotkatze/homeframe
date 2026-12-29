/**
 * Whether this screen has the guests' Wi-Fi card (backend moments/wifi.py,
 * #351): a Guest screen, or one the admin picked, with the guest Wi-Fi set
 * and its feature on, says so in hello (`wifi: true`). The card itself is read
 * when opened (GET /api/moments/wifi), so the password is never in hello.
 */

let wifi = false;

/** From the hello message (absent: no card). */
export function setWifiCard(hello) {
  wifi = hello?.wifi === true;
}

export function hasWifiCard() {
  return wifi;
}
