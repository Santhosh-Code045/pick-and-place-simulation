# Pick-and-place commissioning lab

Run `node server.mjs` in this folder and open [the local cell](http://127.0.0.1:8080) in a browser with WebGL. Node 22+ is recommended. No npm install or hardware is needed. The browser also works by opening index.html directly, with separate storage and no external bridge. Three.js r160 is bundled locally under vendor with its MIT license.

## First demonstration

1. The saved ladder starts automatically. On first use this is the default 21-rung program. Drag the view to orbit, use the zoom buttons, or select Top to inspect placement. Reset view restores the camera. Reset cell restarts with a fresh empty pallet and the selected carton color. The counters are session totals.
2. Watch the carton break the photoelectric beam. At the end of the belt, a proximity switch stops the conveyor. The color reader and load cell read the stationary carton. The robot waits for permission, closes the gripper, confirms grip and loads the pallet. The green ladder paths show the last browser scan. Look in I/O for all inputs and outputs.
3. Red prefers the right side. Blue and green prefer the left. Each side fills the back and front positions, then a second layer. When one side fills, the other accepts overflow. After eight cartons the mobile carrier drives out and an empty carrier docks. Use 5× speed to demonstrate this quickly.
4. Select rung 02, change Red to Blue, update the description and choose **Keep rung**. Select **Check** and **Save & run**. Choose Blue under Next carton to feed blue cartons after the current one. Blue now goes right. The lane choice is sampled when grip is confirmed. Select **Default** and **Save & run** to go back.
5. Try changing the timer on rung 17 from 300 to 1300 ms. A typical cycle changes from 6.80 to 7.80 simulated seconds. A dispatch cycle takes longer. Editing a draft does not interrupt the current controller. Save & run restarts with an empty pallet.
6. Try setting a timer to 45 ms. The terminal reports the exact rung and expected units. Click the message to reopen it. Fix it or use Undo. Check tests a valid draft with eight mixed cartons in a separate simulated cell. A trial warning can indicate an intentional wait. Syntax errors block execution. The trial does not guarantee every possible input combination will work.

## Sharing and saving programs

- Name the working program above the ladder. Each committed rung edit is autosaved, including incomplete drafts. **Save copy** creates a named version without changing the active simulation. **Save & run** saves another version and starts it.
- **Programs** lists the protected factory default and earlier versions. Search by name. **Open** loads a copy into the editor. The running version stays active until Save & run.
- **Delete** moves just that version into Trash. **Recover** returns it to the library. **Delete forever** requires confirmation. Removing a version leaves the current editor, running program and recipients’ copies intact.
- **Copy lab link** copies the hosted simulator address. **Share** creates a link with one compressed ladder in the URL fragment. The recipient must be able to access the site and choose Save & open copy. The fragment contains the name and rung descriptions, so leave private information out. Copies are independent. Existing links cannot be revoked by deleting the original.
- Storage is per browser profile and site address. Programs on localhost do not migrate to the hosted site automatically. Use **Programs / Export all** in the old browser and **Import JSON** in the new one. The export excludes Trash. The importer also accepts history backups containing ladder entries. No server account or shared program database is needed.
- The hosted build contains only the static browser simulator and the bundled Three.js library. Only the local Node server supports the Modbus bridge.

## Ladder reference

The browser runs a teaching subset of ladder logic. Each rung contains paths of contacts and one output. Click any rung to edit, add contacts or branches, reorder or delete it. The buttons in the editor wire the contacts automatically.

| Symbol | Operation |
|---|---|
| NO and NC | Test a bit for 1 or 0 |
| =, <>, <, >, <=, >= | Compare an input against an integer |
| Series and parallel | AND within a branch, OR across branches |
| Coil | Write 1 when powered, 0 otherwise. Use one writer per coil |
| M1 to M4 | Internal coils for use on later rungs in the same scan |
| TON T1 to T4 | On-delay in 50 ms steps. Reset when the path goes false |
| MOV | Set NextPhase or Fault when powered. The last powered write wins |

Each browser scan reads a sensor snapshot, initializes command outputs to zero and NextPhase to Phase, then evaluates all rungs in order. The simulator checks interlocks before moving the model. One scan represents 50 ms. Age counts completed scans in the current phase. The editor controls decisions and timing. The robot geometry, slot positions, two-link inverse kinematics, motion paths and sensor locations are defined in JavaScript. This model does not simulate rigid-body collisions or industrial safety hardware.

| Phase | Action | Feedback |
|---|---|---|
| 0 | Feed | Present |
| 1 | Stop conveyor | Stopped |
| 2 | Check readiness | Ready, PalletPresent |
| 3 | Permit pick | AtPick |
| 4 | Clamp | Gripped |
| 5 | Transfer | AtTray means the assigned pallet slot |
| 6 | Release | Placed |
| 7 | Return | Home |
| 8 | Dispatch if full and wait for next feed | T1, PalletPresent, Full off |

Photoeye pulses on the infeed. The color bits and Weight in grams are active at the pick position until pickup. The scale uses a repeating simulated weight pattern independent of carton color. Rung 03 turns on the amber beacon for loads of at least 900 g. Force is simulated in newtons. Loaded counts occupied pallet slots. Full is true at eight.

## Tests, safety and storage

- Inject one fault at a time. Missed pick suppresses grip feedback, sensor failure suppresses the proximity switch, and robot timeout blocks robot motion. Late injections may queue for the next cycle. Reset cell clears the fault. The next successful cycle records recovery in simulated seconds, excluding operator wait.
- Open guard or press E-stop to inhibit motion independently of the ladder and freeze the load. Close the guard, release E-stop, select Safety reset, then Resume. This is an educational simulation only. Never connect it to physical equipment.
- Run tests checks the saved browser program in isolated cells. Scroll the PLC terminal to see all results. Run `node test.mjs` to test baseline operation, faults, interlocks, pallet exchange, sensor values, routing, timers, branches, internal coils and rung feedback.
- History uses IndexedDB for saved ladder versions, session starts, placements, cycle results, faults and tests. Restore opens a draft. Earlier text programs remain downloadable. Export JSON before clearing site data. The latest ladder draft and running version use localStorage. Keep the same browser profile and URL.

## Optional external OpenPLC simulator

The default controller runs in the browser. The OpenPLC tab exports equivalent Structured Text for manual compilation and deployment. It does not upload a program or export a native ladder project. The external connection needs a dedicated local simulation runtime and a compatible program. Redeploy after edits. The previous 19-word program is incompatible with the new map.

1. Export the checked ladder and compile the file with your OpenPLC toolchain. If entering it manually, use the exported variable declarations and program body in a cyclic task scheduled every 10 ms.
2. Map 31 contiguous Modbus holding registers beginning with %MW0. The local bridge expects Modbus TCP at 127.0.0.1 port 1502, unit 1, zero-based start address 0. If the actual mapping differs, set the offset and port when starting the server, for example `MW_BASE=1024 PLC_PORT=502 node server.mjs`.
3. With both IDs initially zero, open one tab and choose Connect OpenPLC. The browser posts input words to /scan. The server writes them and a new request ID via FC16 and reads the responses via FC03 after a matching reply. Connection failure stops the model. Select Use browser PLC to return. Live power highlights are available in browser mode.

| Words | Signals in order |
|---|---|
| %MW0–9 | Present, Stopped, Ready, AtPick, Gripped, AtTray, Placed, Home, Age, Phase |
| %MW10–18 | Photoeye, Red, Blue, Green, Weight, PalletPresent, Full, Force, Loaded |
| %MW19–28 | Belt, Permit, Clamp, Transfer, ReturnHome, NextPhase, Fault, RightLane, Dispatch, Beacon |
| %MW29–30 | RequestId, ReplyId |

The updated bridge was tested against a local mock. Live OpenPLC compilation and execution remain unverified. To repeat the protocol test, start the default Node server, leave port 1502 free, and run `node test.mjs --bridge` in another terminal.
