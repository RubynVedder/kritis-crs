# KRITIS-CRS by Rubyn AI

🇩🇪 [Deutsche Version](README.md)

**Cascade & Resilience Simulator**: a local cascade and emergency-operation simulator for critical infrastructure. It shows how failures in power, IT/OT or equipment propagate through dependencies, when the core service is lost and which measures keep it alive. Runs fully offline in the browser – no cloud, backend or database.

![KRITIS-CRS – blackout scenario with emergency-operation analysis](docs/screenshot.png)

🌐 **Try it in your browser (no installation):** https://rubynvedder.github.io/kritis-crs/

⬇️ **Download (ready-built ZIP):** https://github.com/RubynVedder/kritis-crs/releases/latest – unzip and put the folder on any web server, e.g. `npx serve kritis-crs`

🎬 **Video (4 min, German):** https://youtu.be/FTMqEMX0QwE

## The problem it addresses

Critical infrastructure rarely fails all at once – it fails in chains. Buffers, UPS and backup generators often hide dependencies for hours: an "IT-only" outage becomes visible only when the water reservoir runs dry. KRITIS-CRS makes these chains traceable and turns emergency measures into minutes of time gained.

## Features

| Area | Description |
|---|---|
| **Dependency graph** | Nodes by domain (energy, IT/OT, process, external, core service), hard and soft dependencies, redundancy groups (e.g. "1 of 2 pumps"). Power / control / process layers can be toggled individually. |
| **Time-discrete simulation** | t+0 to 8 h (optionally 24 h / 72 h) in 5-minute steps. Buffers, tolerance times, UPS, diesel with load-dependent fuel use and overload trip. Cycles (e.g. DNS ↔ VPN) are resolved iteratively; a warning appears if no stable state is reached. |
| **Cascade log** | Every state change with time, direct cause and root cause. |
| **Emergency core & SPOF** | Smallest viable core found (bounded search, see limits), single points of failure, recommended load shedding and manual-operation steps – with survival time before/after. One click applies the recommendation to the simulation. |
| **Reset / rollback** | "Zurücksetzen" fully restores the initial state (failures, events, load shedding, time, view). |
| **Export / import** | Save and load scenarios as JSON, automatic backup in the browser (`localStorage`). |
| **Editor** | Edit nodes, edges, parameters and timeline events (failure, restore, refuel …) live. |

Ships with two sample models (switchable at the top left):

- **Municipal waterworks** (16 nodes) with three scenarios: creeping IT outage, blackout with backup-power overload, combined cyber + power incident.
- **Cold chain under remote attack** (11 nodes), modelled on the pattern of the autumn 2026 attacks on supermarket and pharma refrigeration: controllers exposed on the internet, defrost mode forced at night. Scenarios: unprotected (cold chain lost after 60 min), same attack with a **local safety limit** (defrost command blocked, cold chain holds – does not protect against an attack that switches cooling off), alarm plus manual operation after 40 min. New building blocks: *manipulated remote command* and *local safety interlock*. The matching free check for businesses is [Cooling Check](https://github.com/RubynVedder/kuehl-check).

The user interface is in German.

## Model limits (stated openly)

- **Deterministic, no probabilities:** every component works or fails – no diesel start failures, no failure rates, no ranges. The result is *one* course of events under the entered assumptions, not a risk statement.
- **Simplified physics:** diesel consumption linear with 30 % idle share, buffers drain linearly, no hydraulics, no temperature curves, no voltage/frequency effects. Inrush currents are not modelled.
- **5-minute grid:** events and tipping points are rounded to 5 minutes.
- **Feedback loops (cycles):** resolved iteratively per time step. If no stable state is found after 20 passes, the analysis shows a warning – that time step is then uncertain. Overload trips are only checked on the stable state.
- **Emergency core:** the solver searches for smallest node sets but stops at 64 candidate sets, so "minimal" is not guaranteed for large graphs. Load shedding and manual steps follow simple rules (smallest load first, lowest depth first), not an optimisation.
- **People and time:** reaction times, staff availability, travel and repair durations are only present through events you set yourself.
- **Sample values:** all numbers in the bundled models are plausible choices, not measurements.

## Install & run

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev      # runs at http://localhost:5173
```

More commands:

```bash
npm test         # simulation engine tests (Vitest)
npm run build    # static build in dist/ – no server logic required
```

## Structure

```
src/types/kritis.ts               data model
src/data/waterworksScenario.ts    sample waterworks + scenarios, model list
src/data/coldChainScenario.ts     cold chain under remote attack
src/engine/cascadeEngine.ts       simulation (testable without the UI)
src/engine/emergencyCoreSolver.ts emergency core, load shedding, SPOF, manual operation
src/components/                   graph, node cards, analysis panel
```

## Disclaimer

KRITIS-CRS is a **simulation and illustration tool with sample values**. It does **not replace a control room**, operational management or **any official safety, risk or emergency assessment** (e.g. under KRITIS regulations or NIS2). Results depend entirely on the assumptions entered and must be reviewed by qualified people before use. The bundled waterworks is fictitious and contains no data from real facilities.

## License

Free to use as open source under the [MIT License](LICENSE).

---

Ideas, concepts and implementations in collaboration with Richel Vedder.
