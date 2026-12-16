# Topic 14 · Robot–PLC virtual commissioning

Run `node server.mjs` from this folder and open http://127.0.0.1:8080 in Chrome. Node 22+ is recommended. No npm packages, ROS or hardware are required. Opening index.html directly also runs the browser model, with separate storage and no bridge.

## Demonstration

1. Observe a full automatic cycle. Each scan represents 50 ms of simulated time. A moving carton trips the sensor, the belt stops, the robot acknowledges readiness, the PLC permits the pick, the gripper confirms engagement, and the arm transfers, releases and returns before the next carton. This is an illustrative 2D model with scripted motion, without collision physics.
2. Select I/O to see live values. Phase is the current step numbered 0–8. Age is the number of scans spent there. NextPhase requests the next step. The simulator checks transitions against the feedback and trips on invalid commands. The event log shows the latest 100 events with cycle-relative timestamps.
3. In PLC editor change the phase 8 delay from Age >= 6 to Age >= 26. Save & run restarts the browser controller. Cycle time should increase from 6.80 to 7.80 simulated seconds. Load default then Save & run to revert. Browser syntax is limited to the constructs shown in the default program. Each scan initializes outputs to zero and NextPhase to Phase, then runs statements in order. No arbitrary JavaScript runs from the editor.
4. Inject one fault at a time. Missed pick suppresses grip feedback, sensor failure suppresses presence, and robot timeout freezes arm motion. Late injections can queue for the next cycle. Reset cell clears faults and starts with a fresh part. The next successful cycle records recovery in simulated seconds, excluding time waiting for operator action. Run automatic tests checks the saved browser logic on isolated cells. Run `node test.mjs` for the baseline.
5. Open the guard or press E-stop. The independent simulator inhibits motion regardless of PLC requests, freezes the load, and requires closing the guard, releasing E-stop, Safety reset and Resume. This illustrates separation of functions only. It is not safety-rated. Never connect this demo to physical equipment.
6. History stores sessions, applied code versions, completed cycles, faults, operator events and test results in IndexedDB. Restore loads code into the editor. The active program and latest draft persist locally. Use Export history JSON before clearing site data. Use the same browser profile and URL each time. Counters reset on reload.

## Optional OpenPLC integration

Use only a dedicated local simulation runtime. Export .st downloads the editor contents wrapped in a cyclic program. Compile and deploy through your OpenPLC tools. If using a graphical project, define the located INT variables in the variable table, copy the program body into a Structured Text POU and schedule it every 10 ms. No automatic deployment is performed.

Enable a Modbus TCP server on loopback port 1502 with unit 1. Configure the holding register map with %MW0 at zero-based address 0 and at least 19 words. If your mapping differs, restart the bridge with e.g. `MW_BASE=1024 PLC_PORT=502 node server.mjs`, using the actual offset and port. See [OpenPLC addressing](https://edge.autonomylogic.com/docs/openplc-editor/communication/modbus/addressing/).

| Memory | Direction | Signals in order |
|---|---|---|
| %MW0–9 | Cell to PLC | Present, Stopped, Ready, AtPick, Gripped, AtTray, Placed, Home, Age, Phase |
| %MW10–16 | PLC to cell | Belt, Permit, Clamp, Transfer, ReturnHome, NextPhase, Fault |
| %MW17–18 | Synchronization | RequestId written by bridge, ReplyId echoed by PLC |

Start with both IDs at zero. Use one browser tab. Select OpenPLC → Connect OpenPLC. For each simulated scan the local server writes feedback and a new request ID via FC16 and reads outputs via FC03 after acknowledgement. Verify a complete cycle and all three injections manually in this mode. Communication failure stops the model. Check the running program, mapping and IDs before resetting. Save & run switches to the browser program. Export and redeploy changes for external operation.

The bridge was tested against a mock Modbus endpoint. Live compilation and runtime compatibility remain unverified. To repeat the protocol test, with the default bridge running and port 1502 free, run `node test.mjs --bridge`.
# pick-and-place-simulation
