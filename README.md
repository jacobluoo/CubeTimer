# Cube Timer

A Rubik's cube (3x3) timer that watches you solve through a camera, works out the turns you made,
and lets you replay and correct them afterwards. It needs no smart cube.

> **Status: prototype.** The timer, scramble check, recording and review screen work in automated
> tests. Turn tracking works on simulated video but **does not work on real solves yet**
> (see [Known problems](#known-problems)).

## How a solve works

1. **Scramble:** the app shows a scramble. Start from a solved cube, white on top and green in front.
2. **Scan cube:** show each face to the camera. This learns your cube's colours in the current light
   and checks the scramble. If it doesn't match, the app tries to say why: a wrong turn, a wrong
   starting position, or misread colours.
3. **Solve:** press Space to start. The clock stops when the camera sees the cube solved, or when you
   press Space again.
4. **Review:** watch the video beside a 3D cube, step through the turns, and fix any that are wrong.
   If the turns solve the scramble, you also get cross / F2L / OLL / PLL times.

You can also analyse an existing video of the displayed scramble. That path has not been tested yet.

## Running it

Needs Node 20 or newer, and Chrome or Edge. There are no packages to install.

```
npm start
```

Then open http://localhost:5173.

Solves and videos are stored in your browser and never uploaded. **Export data** in Review saves a
video and a `.json` file; allow multiple downloads if the browser asks.

### Recording tips

- Put a bright light in front of you. Dim light can slow the camera down and blur turns.
- Hold the cube close and near the middle of the picture.
- Turn slowly, and keep your fingers off the pieces where you can.
- Scan again whenever the light changes.

## How it works

| File | Job |
|---|---|
| `public/cube.js` | Cube model: turns, scrambles, solved check, CFOP stages |
| `public/vision.js` | Finds cube faces in a frame and reads their colours |
| `public/scan.js` | Learns the six colours by sorting all 54 pieces into groups of nine |
| `public/check.js` | Compares the cube with the scramble and explains differences |
| `public/decoder.js` | Works out the turns from the face readings |
| `public/decoder.worker.js` | Runs the decoder in the background |
| `public/render.js` | Draws the 3D cube |
| `public/store.js` | Saves solves in the browser (IndexedDB) |
| `public/app.js` | Timer, recording and review screens |
| `server.js` | Small local web server |

**Finding faces.** No trained model is used. One method finds sticker shapes by their edges, which
suits stickered cubes. The other looks for the four dark holes around a centre piece, which suits
stickerless cubes. The app picks whichever works better.

**Working out turns.** The decoder starts from the known scramble and searches through legal turns for
a sequence that fits what the camera saw and ends solved. This happens after the solve, not live.

## Tests

```
npm test                     # unit tests and simulated solves
node test-support/e2e.mjs    # the real app in a headless browser with a simulated cube
```

The second command needs the server running. `test-support/` also holds the simulated camera, a crop
from a real webcam picture, and small scripts for measuring accuracy.

## Current state

**Simulated video:** clear solves, and most partly hidden ones, are recovered exactly. These tests hide
whole frames but never put fingers over the cube, so they overstate real accuracy.

**Real video:** in the first real solve (33 seconds, laptop webcam), a full face was found in only
7 of 493 frames when the video was re-analysed, and some of those were false. The turns it produced
were wrong. That solve was recorded before **Scan cube** existed.

## Known problems

### Open: reading the cube

| Problem | Example from the real solve | Likely fix |
|---|---|---|
| **Hands or bright patches read as white pieces** | At 19.1 s it reported a solid white face, probably a hand or a washed-out patch | Ignore skin, and only read inside the cube's outline |
| **False faces built from the wrong pieces** | At 27.7 s it fitted a whole 3x3 grid onto one strip of the top layer; at 32.6 s part of the grid was off the cube | Locate the whole cube first, then place the grid |
| **Fingers cover pieces** | Most frames checked had fingers over part of a side face, and all nine pieces must be visible | Read whichever pieces are visible |
| **Tilted faces missed** | At 15.3 s a face was almost fully visible but not found | Work out the cube's tilt |
| **Washed-out colours** | Yellow looked nearly white and orange looked pale | Better light; ignore blown-out areas |

### Open: camera and tracking

| Problem | Detail |
|---|---|
| **Low frame rate** | The camera is rated for 30 frames per second, but the video had 15, probably because of dim light. Fast turns blur or are missed |
| **Too few readings to find the turns** | The live tracker got 9 readings in 33 s, with a gap of about 13 s. It listed 7 turns that did not solve the scramble |
| **Solved cube not noticed** | The clock did not stop by itself, although the last frame shows the cube solved |
| **Slow results** | Simulated stickerless solves took up to about 20 s to work out |
| **Colours shift during a solve** | The webcam changes brightness and tint by itself, so scanned colours can drift |

### Fixed, but not yet confirmed on a real cube

| Problem | Fix |
|---|---|
| Yellow read as green, because the webcam adds a blue-green tint | **Scan cube** learns the colours from the cube itself |
| Correct scrambles marked wrong, from faces seen while still scrambling | Old readings are cleared when the cube changes |
| One misread piece failed the whole scramble check | Up to three misread pieces are allowed |
| Blue logo on the white centre confused the finder | The middle of the centre piece is ignored |

### Limits of the approach

- Whole-cube rotations are not shown, and slice turns appear as two face turns (M becomes R and L').
- When opposite faces turn together (R L or L R), the order cannot be known.

## Next steps

1. Build a new reader that locates the whole cube and its tilt in each frame.
2. Read only the pieces that are visible, ignoring skin and washed-out areas.
3. Feed those partial readings into the decoder.
4. Measure accuracy on real solves with written-down turns.
