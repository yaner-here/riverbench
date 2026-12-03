# Offline strategy batches

Build the catalog and replay CLI with `cmake -S native/gto -B tmp/build-gto` and `cmake --build tmp/build-gto --target river-gto-catalog`. The executable is written to `tmp/build-gto/catalog/`. This target preserves the versioned publication formats and sampled preflop protocol. The interactive full-tree solver uses the separate `river-gto` engine.

Run the versioned batch runner with Bun and a built `river-gto-catalog` executable.

```sh
bun scripts/gto/batch.ts --manifest /work/batch.json --solver /work/bin/river-gto-catalog --output /work/results --jobs 2
```

Each job invokes the native solver with its explicit `.gto` model (`river-gto-v1` or `river-gto-v2`). Set `"backend": "compact"` on a job (or pass `--backend compact` on the CLI) to execute `river-gto-catalog compact` for exact postflop 2-active-seat NLHE/PLO4/PLO5 Flop/Turn/River spots; set `"backend": "sample"` with `"sample": {"seed": 1, "abstraction": "canonical", "evalIterations": 4000}` for sampled MCCFR preflop/multiway certification (`sampled_mccfr`); omitted or `"solve"` executes `river-gto solve`. See [profile-specs.ts](../../app/data/gto/profile-specs.ts) for explicit 19-profile specifications (NL25–NL500 & PLO4/PLO5 rake schedules, Big Blind Ante & UTG live straddle amounts, cEV/ICM/PKO/chip_ev_pko tournament models, `compact_trunk` continuation trees, and v1/v2 replay trace generation), `posterior.ts` (`river-gto-posterior/v1` and multi-street `v2`) for Bayesian range projection across Preflop, Flop, Turn, and River (including `--canonical` suit expansion), and `convert-native-output.ts` for translating native output into spot payloads. Choose `--jobs` for process-level concurrency and set native thread counts in each model. `--timeout-ms` optionally limits each native process, including the profile probe. An interrupted job without an accepted receipt can be rerun by repeating the command. `--require-complete` also fails the run when the supplied catalog has uncovered spots.

## Generate the GTO library

Run from the repository root with a compiled `river-gto-catalog` executable that supports held-out best-response evaluation. By default the preflop catalog runner replays the versioned opening and response paths in `preflop-base-paths.json` under the current profile rules. It expands the same catalog with multiway calls, squeezes, 4-bet responses, all-in responses and the action prefixes used to reach them. The initial plan covers all 65 profile/depth groups and writes the current rules, catalog, per-group models and coverage CSV. Pass `--dry-run` to generate the plan alone, or `--profile` and `--depth` for a targeted run.

```sh
bun scripts/gto/solve-preflop-catalog.ts --bin /work/bin/river-gto-catalog --out exports/gto-results-preflop-65depths
bun run db:overlay-gto --dir exports/gto-results-preflop-65depths
```

The runner publishes the manifest and evidence sidecar after every planned decision passes replay, strategy and held-out metric validation. Rerunning the same command can reuse verified raw solves in `.work`. Unvisited decisions are solved from their replayed public state with uniform private ranges. When a trained decision has no evaluation reach, its frequencies use prior weights and its evidence marks conditional EV and equity as unavailable. The SHA-256-checked overlay described in [GTO database](../../docs/GTO-DATABASE.md) imports the preflop result into an existing library.

For a supplied historical inventory, pass `--catalog /work/corrected-preflop-catalog.json` to use the explicit-catalog workflow. For mixed-street generation, use `solve-19-scenarios.ts --solver /work/bin/river-gto-catalog --output exports/gto-results`. The `db:build-gto` command builds the baseline library and imports discovered native results.

Strategy frequencies use on-policy reach when the solver reports it. Expansion distributes each canonical or bucket row's reach across its represented combos without changing the row's total. The payload records `reachSource` for reported or inferred reach and `effectiveRangeCombos` for the relative combo mass. The overlay preserves these fields and the fractional action combo counts.

## Inputs

A batch manifest references an exact catalog and one job per expected spot. SHA-256 digests are 64 lowercase hexadecimal digits. Paths in the manifest are relative to its directory or absolute. `solverSha256` optionally pins an expected binary digest. The runner records and executes the exact binary it stages in either case.

```json
{
  "schema": "river-gto-batch/v1",
  "catalog": {"path": "catalog.json", "sha256": "<sha256>", "reference": "Published target inventory and revision"},
  "jobs": [
    {
      "spotKey": "CashHuGeneral_HuNL100R100|100|R2.5-C|0|2c3d7h|||",
      "profile": "CashHuGeneral_HuNL100R100",
      "depth": 100,
      "actorPos": "BB",
      "actorSeat": 0,
      "model": {"path": "models/example.gto", "sha256": "<sha256>"},
      "source": {"path": "sources/example.json", "sha256": "<sha256>", "reference": "Exact spot source and revision"},
      "threshold": {"nashConv": 0.001, "units": "chips"}
    }
  ]
}
```

The keys above are syntactic examples. Use a checked target inventory for a real run. The catalog structure has schema `river-gto-catalog/v1` and a nonempty `spots` array. Each spot contains `spotKey`, `profile`, `depth`, and optionally `actorPos`. When present, `actorPos` must be supplied by the job and its source. The exact key includes the profile, depth, preflop action line, history index, and board. Postflop keys also carry flop, turn, and river action lines, retaining empty parts. The runner preserves board order and key spelling.

Use the read-only exporter to obtain the existing Workbench lookup catalog. It checks keys against the SQLite lookup columns and reads no stored solver payloads. Supported scopes are `all`, `preflop`, `flop-roots`, `turn`, and `river`. For separate target inventories that include keys beyond the old database, provide the corresponding reference catalog directly.

```sh
bun scripts/gto/export-catalog.ts --db data/gto-library.sqlite --output /work/catalog.json --scope all
```

Each source envelope is `river-gto-source/v1` and repeats the exact `spotKey`, `profile`, `depth`, `actorSeat`, and `actorPos` if used. It also contains `modelSha256`, `reference`, and `kind` set to `self_generated` or `authorized_external`. External provenance requires at least one attachment. `attachments` is an array of `{path, sha256, reference}` entries relative to the envelope directory. Demo sources are rejected. Include the source material and method for ranges, actions, cards, betting state, and utility in the envelope and its attachments as appropriate for the source. The envelope ties the exact action history to the supplied initial state. The runner independently confirms the exact board, profile, depth, actor seat and root actor strategy. It records action-path correspondence as a source assertion because the `.gto` state format begins at a snapshot of the hand.

## Acceptance and recovery

A spot receives an accepted receipt only after all custody and identity checks, native solving, validation of the returned strategy and best-response metrics, and a measured NashConv at or below the spot threshold in its declared units. `chips` is used for chip EV, and `prize_units` for ICM and PKO. A model with no root actor decision does not receive a receipt.

- `results/<sha256(spotKey)>/<resultId>.json` contains accepted receipts. The ID covers the exact key, actor, threshold, catalog reference, model bytes, source envelope and native solver binary. The raw native JSON receipt data is referenced by `stdoutSha256`.
- `evidence/sha256/<first_two_characters>/<digest>` preserves the unmodified manifest, catalog, model, source, attachments and native output bytes. The executed binary is archived under `evidence/solvers/<digest>/`. Independent verification can rehash the files and rerun the accepted model using the archived binary and its runtime dependencies.
- `attempts/` contains diagnostics for failed jobs. `invalid-receipts/` contains prior receipts whose cached evidence no longer passes verification. No failed job creates an accepted receipt.
- `runs/<manifestSha256>.json` summarizes the last invocation for that manifest. The same summary is emitted to stdout. `accepted` counts both new and verified reused successes. `uncovered` is the reference catalog size less successes in this manifest.

Receipts and summaries are written via same-directory temporary files, synced and atomically renamed. The runner verifies cached identity and checksums and revalidates the raw output before reuse. Required inputs must still be present and match their digests when rerunning. Exit codes are 0 for a successful requested batch, 1 for failed jobs or unmet `--require-complete`, and 2 for an invalid run configuration or infrastructure error. Changing the model, source, binary or threshold creates a new receipt identity. The runner writes an offline evidence archive and leaves the application's SQLite databases untouched.

## Project private ranges from an accepted preflop solve

```sh
bun scripts/gto/posterior.ts --request /work/posterior-request.json --evidence /work/results --output /work/projected.json
```

The request has schema `river-gto-posterior/v1`, `priorReceipt` as `{path, sha256}`, the exact `targetSpotKey`, and `actions` in observed order. Each action has `seat`, native `action` such as `raise:5`, and `legacyAction` such as `R2.5`. The receipt path is relative to the request. The target is a flop root of the same profile and depth. The archived preflop strategy must contain the precise action trace and a decision at the resulting flop. The native raise target must agree with the legacy action in big blinds.

For each private combination, projection multiplies its starting weight by the accepted strategy probability of that seat's observed actions. It removes board blockers and zero-likelihood hands, retains folded seats as blockers, and reports each remaining relative weight and its per-seat normalization factor. Positive-weight hands require all relevant strategy rows. A restricted deck is supported when every board-compatible hand within each seat blocks the same number of permitted deck cards. Otherwise the observed flop likelihood cannot be represented by the per-seat product used by the poker builder and projection fails. The result is an input for constructing a flop model with the separately specified betting state and utility.

## Audit accumulated coverage

```sh
bun scripts/gto/audit.ts --catalog /work/catalog.json --evidence /work/results --output /work/audit.json --require-complete
```

You can repeat `--evidence` to combine archives. The audit verifies the exact catalog digest, the accepted receipt identity, the archived originating manifest, source and attachments, model, sealed solver binary, native profile listing, native output, and acceptance metrics. It revalidates archived data without executing archived binaries. `--solver-sha256` optionally limits coverage to an independently pinned binary. SHA-256 receipts give integrity and traceability within the archive. They rely on the originator to authenticate the declared source and custody of the build.

Verified receipts with the same content identity count once. Distinct verified result IDs for one key are ambiguous until explicitly pinned. Supply `--pins` pointing to a `river-gto-audit-pins/v1` JSON file with a `pins` array of `{spotKey, resultId}`. A pin must select a verified receipt. Conflicting raw strategies at the same result ID are rejected. The report lists covered, uncovered, ambiguous and invalid-pin spots, plus invalid or ignored receipt counts. `--require-complete` exits 1 if the selected inventory is not fully covered. A pin that cannot be verified also exits 1. The audit never writes a Workbench strategy record.

### Require native public-state proof

Add `--require-replay` to batch and audit to require native replay evidence for each exact flop root. Add `--require-preflop-replay` to require the same evidence for each exact preflop decision. The flags can be combined. Defaults still admit source assertions without replay where the evidence is optional. A declared proof is always checked. Put the following resource references in the source envelope, relative to its directory or absolute.

```json
{
  "replay": {
    "startModel": {"path": "start.gto", "sha256": "<sha256>", "reference": "Approved forced-post model revision"},
    "trace": {"path": "root.trace", "sha256": "<sha256>", "reference": "Exact named public history revision"}
  }
}
```

The runner seals both files and runs the archived `river-gto-catalog replay`. It checks forced posts, named actors, legacy action tokens against the exact key, the exact board, all public seat balances and commitments, state and utility rules, and the legal actions in every solved root strategy row. The catalog may specify exact `livePositions`, clockwise `seatPositions`, and ordered `startingStacksBb` before forced posts. The gate checks each supplied field. The `.gto` depth field is a catalog key. Use `startingStacksBb` when a particular release requires exact stack sizes.

A verified receipt stores the native report checksum in `replayOutputSha256` and marks its evidence as `native_public_replay` with scope `public_state`. The audit revalidates the sealed inputs and archived report without executing the binary. This evidence concerns public betting legality and the supplied public model. Private ranges require their own source and verification.

## Reproduce revised target inventories

```sh
bun scripts/gto/emit-corrected-catalogs.ts \
  --flop-audit data/offline-tier3/corrected-flop-catalog-audit.json \
  --ancestor-audit data/offline-tier3/flop-ancestor-preflop-audit.json \
  --output-dir data/offline-tier3 --verified-uniform-depth
```

The emitter joins the audited corrected flop families to their original exact board keys and verifies that each ancestor is a strict action-prefix consumer of an audited family. It emits two new `-v2.json` catalogs with named seat order and, for flop roots, exact live players and public pots. `--verified-uniform-depth` records the modeled starting-stack equality established for these source audits. Omit it for inputs without that evidence. Originals and their source hashes are retained. The emitted `strategyStatus` remains `uncovered` until independently validated strategy receipts exist.

## Four-way preflop pilot

Run the native NL50 pilot for the 100 bb BB decision after UTG raises to 2.5 bb, HJ and CO fold, and BTN and SB call. Build the [native executable](../../native/gto/README.md) first. Each invocation writes to a new output directory.

```sh
bun scripts/gto/multiway-preflop.ts --solver /work/river-gto-catalog --output /work/bb-pilot --iterations 12000 --evaluations 65000 --threads 4 --max-work 3000000000
```

The launcher replays both the exact BB decision and the UTG response to a 14 bb squeeze. It uses the NL50 profile rake of 5% capped at 2.5 bb, with no flop no drop. The four live seats make separate decisions. Folded seats still receive private cards for removal effects. The BB can raise to 14 bb or shove. A public-history override gives UTG a 29.5 bb raise or shove after the squeeze. The continuation allows one half-pot flop bet and checks through the turn and river. It preserves all 169 NLHE starting hand classes and buckets later streets. The last seed uses twice the base training budget. `--checkdown` produces a control with every postflop street checked through.

`report.json` records the model digest and independent audit per seed, root class coverage, per-seat sampled deviation gains, aggregate frequencies, and T9s measurements. Each seed has its own batch archive. Its receipt validates the native public replay and archives the raw output for research. The release check across seeds requires full root metrics, at least 100 evaluation deals for each class, sampled NashConv at most 50 bb/100, overall frequencies within 2 percentage points, and T9s call and raise EVs and action frequencies within 0.10 bb and 10 percentage points, respectively. The native sampled deviation metric depends on the evaluation deal count and continuation abstraction.

An optional `--ranges FILE` supplies a JSON object with a `reference` describing the conditional priors and a `ranges` object keyed by `UTG`, `HJ`, `CO`, `BTN`, `SB`, and `BB`. Supply suit-symmetric weights such as `AKs:0.5` and use `*` for BB. Include the action-conditioned ranges for both folded seats. Without a file, the launcher uses local templates and uniform priors for HJ and CO to exercise the model. Those trials and the checkdown control are research only.

With `--stage`, a passing run writes `staging.sqlite` in the output directory. A failed gate exits 1 and preserves `report.json`. Strategy rows in that database carry the sampled source marker and their model and range metadata. The launcher leaves the default library alone. Inspect the model and archived inputs before using a staged result.
