# Cube Timer

A Rubik's cube (3x3) timer that watches you solve through a camera, works out the turns you made,
and lets you replay and correct them afterwards. It needs no smart cube.

> **Status: prototype.** The timer, scramble check, recording and review screen work in automated
> tests. Live turn tracking without the model **does not work on real solves**, and [live reading](#live-reading) with the
> model has only been tried on a simulated cube. After a solve, the **Trained model**
> reader in Review has recovered all three real solves tried so far (see [Reader versions](#reader-versions)).

## How a solve works

1. **Scramble:** the app shows a scramble. Start from a solved cube, white on top and green in front.
2. **Scan cube:** show each face to the camera. This learns your cube's colours in the current light
   and checks the scramble. If it doesn't match, the app tries to say why: a wrong turn, a wrong
   starting position, or misread colours.
   With [hands-free](#hands-free) timing you can skip this step.
3. **Solve:** hold Space and let go to start (see [Starting by hand](#starting-by-hand)), or just make the first turn. The clock stops when the camera sees the cube solved, or when you
   press Space again. After Space the camera looks for one more second, to note that the cube was solved; your time does not change.
4. **Review:** watch the video beside a 3D cube, step through the turns, and fix any that are wrong. Drag the cube to look around it; double-click to reset.
   If the turns solve the scramble, they are split into [steps](#steps-of-a-solve) that you can jump to. The solve's scramble is
   shown at the top, so you can recreate it.

You can also analyse an existing video of the displayed scramble. That path has not been tested yet.

## Running it

Needs Node 20 or newer, and Chrome or Edge.

```
npm install
npm start
```

Then open http://localhost:5173.

The Trained model reader also needs `cube-detector.fp32.onnx` and `cube-reader.fp32.onnx` in
`reader/models/`. They are not in git: download `cubevision-models-v7.zip` (68 MB) from the
[cubevision v0.5.0 release](https://github.com/10FX/cubevision/releases/tag/v0.5.0).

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
| `public/cube.js` | Cube model: turns, scrambles, solved check |
| `public/steps.js` | Splits a solve into cross, pairs and last-layer algorithms, and names them |
| `public/vision.js` | Finds cube faces in a frame and reads their colours |
| `public/scan.js` | Learns the six colours by sorting all 54 pieces into groups of nine |
| `public/cross.js` | Finds the shortest cross |
| `public/suggest.js`, `public/olls.js` | Suggests shorter pairs and one-algorithm OLLs and PLLs |
| `public/check.js` | Compares the cube with the scramble and explains differences |
| `public/decoder.js` | Works out the turns from the face readings |
| `public/decoder.worker.js` | Runs the decoder in the background |
| `public/render.js` | Draws the 3D cube |
| `public/held.js` | Puts rotations, slices and wide turns back, so Review shows the cube as you held it |
| `public/store.js` | Saves solves in the browser (IndexedDB) |
| `public/app.js` | Timer, recording and review screens |
| `server.js` | Small local web server |
| `public/learn.js`, `public/algs.js` | The Learn tab and its algorithms |
| `public/turns.js` | Decides which turns a solve keeps: the model's, unless you edited them |
| `public/live.js`, `reader/live/` | Reads the solve with the trained model while it happens (see [Live reading](#live-reading)) |
| `reader/` | Three ways of working out the turns after a solve (see [Reader versions](#reader-versions)) |

**Finding faces (live).** No trained model is used. One method finds sticker shapes by their edges, which
suits stickered cubes. The other looks for the four dark holes around a centre piece, which suits
stickerless cubes. The app picks whichever works better.

**Working out turns (live).** The decoder starts from the known scramble and searches through legal turns for
a sequence that fits what the camera saw and ends solved. This happens after the solve, not live.

## Tests

```
npm test                     # unit tests and simulated solves
node test-support/e2e.mjs    # the real app in a headless browser with a simulated cube
node test-support/e2e.mjs old    # the same without the live trained model
node test-support/e2e.mjs video  # the live reader fails and Review reads the video by itself
node test-support/e2e.mjs hands  # hands-free: scramble, inspection and solve without a key press
```

The last four commands need the server running. `test-support/` also holds the simulated camera, a crop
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
| **Low frame rate** | The camera is rated for 30 frames per second, but all three recorded solves have 15, probably because of dim light. Fast turns blur or are missed |
| **Too few readings to find the turns** | The live tracker got 9 readings in 33 s, with a gap of about 13 s. It listed 7 turns that did not solve the scramble |
| **Solved cube not noticed** | The clock did not stop by itself, although the last frame shows the cube solved |
| **Slow results** | Simulated stickerless solves took up to about 20 s to work out |
| **Colours shift during a solve** | The webcam changes brightness and tint by itself, so scanned colours can drift |

### Fixed, but not yet confirmed on a real cube

| Problem | Fix |
|---|---|
| Yellow read as green, because the webcam adds a blue-green tint | Lime is turned into yellow before anything reads the picture (`trueYellow` in `public/vision.js`). **Scan cube** also learns the colours from the cube itself |
| Correct scrambles marked wrong, from faces seen while still scrambling | Old readings are cleared when the cube changes |
| One misread piece failed the whole scramble check | Up to three misread pieces are allowed |
| Blue logo on the white centre confused the finder | The middle of the centre piece is ignored |

### Limits of the approach

- Whole-cube rotations and slices are only known after the Trained model reader has run on a solve.
- When opposite faces turn together (R L or L R), the order cannot be known.

## Learn tab

**Learn** lists 25 common algorithms. Start from a solved cube, press Space, do the algorithm as often as it says (the cube
is solved again after that), and press Space. Because the turns are known, each recording:

1. is checked: it is only kept if the stickers fit that algorithm, and better than any other in the list;
2. marks the Trained model reader against what was really done;
3. trains a small network (`reader/learn/motion.mjs`) on what each turn looks like, from tiny grey pictures of the cube.

After 6 recordings the network is judged on recordings it was not trained on. It is only used for reading solves if it
made the reader better there, with parts of the video hidden to make it hard. Recordings live in `learned/` (not in git)
as small pictures and readings, not videos. Delete that folder to start over.

**What is known so far.** Trained on two real solves and tested on another, the network named 26 to 32% of turns
exactly from movement alone. Matching turns to video was tested on the last algorithms of three real solves, played
backwards. Nobody has made real recordings yet, so whether it helps on real solves is unknown.

## Live reading

With the model files in place, the trained model follows the solve while you do it. The page sends about 30 small pictures
a second to the local server, which reads them, stops the clock when the cube is solved, and works out all turns
as soon as you stop. There is no video to read afterwards. The pictures stay in memory and are not saved.

- **Graphics card:** used on Windows (DirectML, first card), if it takes at most 30 ms per frame. Otherwise the processor is used.
  The line under the camera says which one it is. On a Radeon RX 9060 XT everything together takes about 18 ms per frame.
- **Stopping the clock:** needs three faces in view for a few frames, each in one colour. With a strong tint it can be up to
  about a second late, or miss it; Space always works.
- **Games or recorders** that use the graphics card slow the reader down. Frames then wait their turn, so the clock stops later,
  but the time shown is still when the cube was first seen solved.
- **Without the model files**, or if the live reader fails, the older tracking is used and Review can still read the video.

**Tested on a simulated cube only:** a 90-turn, 27 s solve was read exactly, with the turns ready 4 s after the end. In 865
views of unsolved cubes the clock rule never fired. Fingers, blur and real light have not been tried.

### Cube detection setting

**Cube detection** under the camera sets how sure the trained model must be that it sees a cube, so that hands, keyboards or
tiles are not taken for one. A green box shows what it takes for the cube.

- **Strict** ignores the most. **Normal** is the default. **Loose** is for when your real cube is not found.
- It applies to hands-free (until the clock starts) and to **Scan cube**, where a face must also lie on the cube the model found.
  During the solve the model is always forgiving, because hands cover the cube then.
- Without the model files, faces are found by shape alone, and hands or grids can still be mistaken for a cube.

The levels were chosen from varied copies of 7 photos of hands, 13 of grids and 2 of cubes, and from drawn cubes.

### Hands-free

On by default when the model files are in place; switch it off with the checkbox under the camera. No key is needed:

1. Hold a **solved** cube up to the camera, white on top and green in front, and scramble it there. Turns are ticked off as you
   make them, and a wrong turn is named with how to undo it. A cube scrambled beforehand also works: show all six sides.
2. When the app says **Ready**, inspect as long as you like. Turning the whole cube does not start the clock,
   however fast; only turning a face does.
3. The clock starts on your first face turn. If you open with a middle layer (`M`, `E`, `S`), it starts on the next face turn, but counts from the middle layer. It appears a moment late, but counts from when the turn began.
4. It stops when the cube is solved. If it noticed late, the time is set back to the first frame that shows the solved cube.

**Esc** cancels a solve that started too early. **Space** still [starts and stops by hand](#starting-by-hand). The model runs all the time while the Timer
tab is open with this on, so switch it off if you need the graphics card for something else.

**Tested on simulated cubes only.** In the page test the saved time was within 0.1 s. Ten simulated minutes of inspection with misread
stickers gave no false start. One face misread for a moment (glare, a finger) does not start the clock: two faces must show the
turn. If only one face is in view, the clock starts about 2 s late. Counting from the first turn gives slightly shorter times than a competition timer, which starts
when the hands leave it. The rules are in `reader/live/follow.mjs`.

## Starting by hand

This works like a competition timer (Stackmat). Hold Space, or the button under the clock:

1. The clock turns **red**. Let go now and nothing starts.
2. After 0.55 s it turns **green**. Keep holding for as long as you like.
3. The clock starts when you **let go**, and stops the moment you **press** Space again.

Esc while holding calls it off. There is no 15 s inspection countdown.

## Steps of a solve

When the turns solve the scramble, Review groups them into Cross, F2L (one row per pair), OLL and PLL (one row per algorithm).
Click a row's time to move the video and the cube to its start. Each row shows how long it took, its turns, and the pause before its
first turn if that was 0.3 s or more. Turn times are approximate, so pauses are too.

- **A step** starts when the one before it ends, so its time includes the pause. Rotations are not counted as turns.
- **Pairs** end when one more slot is solved with the cross in place. Two solved by the same turn share a row.
- **Last layer:** an algorithm ends when the first two layers are whole again, whichever algorithm you use. During PLL the top must also be
  one colour again, so Y perm stays in one piece. An OLL algorithm that passes through whole layers halfway is shown as two.
- **Turns that run together:** if one step ends with `R` and the next starts with `R`, the reader sees one `R2`. It is shown as an `R` in each
  step. If they cancel (`R'` then `R`), nothing was recorded; both are shown crossed out and not counted.
  If two turns on each side cancel (`U' R'` then `R U`), the split is not found.
- **Names:** all 21 PLLs, and the OLLs on the Learn tab. Other OLLs done in one algorithm get their number.

The rules are in `public/steps.js`.

### Suggestions

Green rows under your steps show what could have been better. **Try it** shows a suggestion on the 3D cube; ← → step through it. No row
means nothing clearly better was found.

| Step | Suggestion |
|---|---|
| Cross | The shortest one (see below) |
| Pair | **Shorter:** the same pair in fewer turns. **Easier first:** a different pair that needs at least two turns fewer than yours could |
| OLL, PLL | **In one:** the one algorithm that does it when you used several. **Shorter:** a usual algorithm that saves two turns or more |

- **Pairs** are put together from the inserts people use (`R U R'`, `R' F R F'` and so on), not from every possible turn, so a shorter but
  awkward way can exist. Solved pairs and the cross always stay whole. Turns count first, then how easy they are; a `y` is not counted.
- **Easier first** looks at one pair at a time, not at what it does to the pairs after it.
- **OLL** numbers are the usual ones, 1 to 57 (`public/olls.js`). Which algorithm feels fastest is personal: these are common choices.

### Shorter crosses

Under your cross, Review shows the shortest one of the same colour if yours took more turns, and how to hold the cube for it. **Try it** shows it on the 3D cube; ← → step through it.

- It is written for the way you held the cube when you began. If your cross was not on the bottom then, a rotation comes first.
- There are often several shortest crosses. The one shown is the easiest to turn by a simple rule: it avoids `B`, `D` and half turns.
- It is for the colour you solved, and looks at the cross only, not at how easy the first pair is afterwards.
- A half turn counts as one turn. So does a slice such as `M` in your own count, but suggestions never use slices.

It is worked out in the browser by `public/cross.js`, which knows how far every possible cross is from solved.

## Reader versions

**The app only uses the Trained model.** After a solve, Review opens with its turns and nothing has to be started. If it could not follow
the solve live, or the solve came from a video file, it reads the video by itself, which takes about a minute; **Cancel** stops that and **Work out the turns**
starts it again. Turns you edited are never replaced, and **Undo my edits** goes back to what the model read. All of it runs in the
local server (`reader/read.mjs`), needs Chrome or Edge, and deletes the saved frames when it finishes. Nothing leaves this computer.

The other two were earlier attempts. They are no longer in the app, but their code is still in `reader/` and runs from the command line.

| Version | How it works |
|---|---|
| **Trained model** | The [cubevision](https://github.com/10FX/cubevision) models find the cube and read its stickers in every frame. A search then runs forwards from the scramble and backwards from the solved cube until they meet |
| **Step by step** | Keeps a simulated cube, draws every possible turn, including half-finished ones, and compares it with the pixels. No trained model |
| **3D fit** | Fits a 3D cube to every frame, reads whichever pieces are visible, and searches from both ends. No trained model |

**Results on three real solves** (same person, cube and webcam), after about a minute to read the video:

| Version | 33.1 s solve | 27.5 s solve | 27.3 s solve | Time |
|---|---|---|---|---|
| **Trained model** | full, 94 turns | full, 90 turns | full, 88 turns | about 1 minute |
| **Step by step** | 18 s, last few turns doubtful | first 11 s | first 6 s | about 2 to 3 minutes |
| **3D fit** | first 6 s and last 7 s | nothing | first 4.6 s | about 2 to 2.5 minutes |

"Full" means the turns lead from the scramble to a solved cube, not that every turn is right: with half the
frames removed, the 27.3 s solve was still "full" but differed from the normal answer in 15 places. There is no written record of the real
turns, so these are the checks (the two partial versions also vary from run to run):

- Given a wrong scramble for the 27.5 s solve, Trained model did not claim a full solve. Working backwards
  from the solved cube alone, it still arrived at the real scramble, all 54 stickers.
- Step by step reads the cube in a completely different way and gives nearly the same opening turns.
  It can also miss a turn early on, so treat it as an experiment.

**Limits.** Some settings of every version were chosen using these same videos, so other people, cubes and
cameras may do worse. `L` and `R` done together can be in either order, and turn times are approximate.

### Seeing the cube from your side

The trained model also estimates how the whole cube is turned in each frame. `public/held.js` turns that into the
24 ways of holding a cube, seen by someone facing the camera, and rewrites the turns the way they were made:
`x y z` rotations, `M E S` slices and wide turns such as `Fw`. One search weighs the frames and the turns
together, so a short misreading is ignored but a quick `M2` is kept. The replay cube follows the same hold and
tilts the way the real one did.
Review uses it for every solve that the model has read.

The turns still do exactly the same thing to the cube. On the three real solves the last layers came out as well-known
algorithms (T, U and H permutations, `Fw R U R' U' Fw'`), which the code knows nothing about. Rotations earlier
in a solve are less certain: `R U' R' y` and `R Dw' F'` can look alike, and small changes in the settings move
some of them. The cost of each kind of turn was chosen on these same solves. The person must face the camera.

To try a version from the command line:

```
CUBE_READER_DIR=<folder> node reader/extract.mjs <solve.webm>     # save the frames, about 1 MB each
node reader/bench.mjs model <solve.json> <folder>                 # or step, or fit
```

Frames saved this way are pictures from your webcam and are kept until you delete them.

## Next steps

1. Check the Trained model reader against a solve with written-down turns, and on more solves.
2. Try hands-free timing on real solves: does the clock start and stop by itself, and never too early?
3. Check the rotations against a solve where they were written down.

## Credits

The Trained model reader uses the models from [cubevision](https://github.com/10FX/cubevision) and adapts
some of its code (Apache-2.0, see `reader/models/LICENSE.txt`).
