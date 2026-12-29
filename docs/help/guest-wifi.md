# Guest Wi-Fi

Show your guest network on a screen as a code. A guest points their phone's camera at it and joins, with nothing to type. Guest Wi-Fi is off until you save a network.

## Set it up

1. Make sure your router has a **guest network**, separate from the one your own devices use. Homeframe never shows your main network: anyone who can read the screen could join it.
2. In the admin, open **Settings → On its own** and find **The guests' Wi-Fi**.
3. Type the **Network name** exactly as your phone shows it, upper and lower case included.
4. Pick the **Security**. Most networks are **WPA or WPA2**.
5. Type the **Password**.
6. Tick **This is my guest network, not the one my own devices use**.
7. Choose **Save the Wi-Fi**.

Saving turns on **Guest Wi-Fi** under **Features**. **Forget it** turns it off again.

## Where it shows

- **Every Guest screen.** A screen with the **Guest** profile (**People → Permissions**) has **Guest Wi-Fi** first in its menu. To stop that, untick **Show the Wi-Fi card on Guest screens** on the same page.
- **The screens you tick** under **Where it shows**. Leave a screen by a door or window unticked, so nobody outside can read it.
- **A Guest Wi-Fi tile** on a board: open **Rooms**, pick the room, and add **Guest Wi-Fi** from the list of tiles. The tile is offered once a network is saved. It is drawn only on the screens above. A board that is also on an unticked screen does not show the tile there.

Nothing else shows it: not the TV, not phones, and not the guest board for visitors on your Wi-Fi (they are already on it).

## Who sees the password

The code holds the password, so any phone that scans it can join. The password in words is for a laptop or a game console with no camera.

**Show the password in words** has two choices:

- **Not on Kid or Guest screens** (the starting choice). Kid and Guest screens show the name and the code, and "No camera? Ask for the password." Every other screen shows the password too. A child's friends and a guest's visitors read the walls as well, and a password written on a wall travels in a photo.
- **On every screen that shows the card.**

The password is kept in Homeframe's encrypted secret store. The admin never shows it again, it never goes into a log or the backup file, and a screen is sent it only when the card opens.

## A password that changes

Some routers change the guest password every day or every week. If Home Assistant has the current password, Homeframe can read it there:

1. Tick **Read the password from Home Assistant**.
2. Pick the entity that holds it: a **sensor**, an **input_text** or a **text** entity whose state is the password.
3. Save.

The password is read each time the card opens, so it is always the current one. If the entity has no value (Home Assistant is restarting, say), the password typed above is used. With neither, the card says the Wi-Fi is not set up yet.

If your router's Home Assistant integration has no such entity, an automation can copy the new password into an **input_text** helper whenever it changes.

## If a phone does not offer to join

- Check that the network name and the password are exactly right. A space or a capital letter counts.
- Hold the phone so the whole code fits on its screen, about a hand's width away.
- On older Android phones, open the camera's QR scanner (or Google Lens) instead of the plain camera.
- A hidden network (one that does not show its name) is not supported yet.

## Turn it off

Turn off **Guest Wi-Fi** under **Features**, or choose **Forget it**. The menu entry and the tile disappear from every screen.
