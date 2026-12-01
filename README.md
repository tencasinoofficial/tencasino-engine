# tencasino engine

The game engine of the tencasino live tables — baccarat (classic, speed, lightning, super 6, peek), dragon tiger
(classic, lightning, casino war), andar bahar, dice board, sic bo, lightning sic bo and money wheel.

It runs inside an **Intel TDX TEE on Phala Cloud (dstack)**. This repository is everything that runs there:
`src/` (no npm dependencies), the `Dockerfile`, and the deployment file `deploy/docker-compose.yml`.
The operator of the casino platform cannot see a card, a die or a wheel stop before bets close, cannot pick a shoe,
and cannot change a result — the engine signs every round, and the platform pays only rounds with a valid engine signature.

## What the engine does

| | |
|---|---|
| Shoe seed | `HMAC-SHA256(master, "tc-v1|<table>|shoe@<start round>")`. The master seed is made inside the TEE on first start and kept on the TEE data disk (encrypted with a key only the TEE gets). |
| Commit | `sha256("tc-shoe-v1|" + seed + "|" + table + "|" + shoe_start)` — public from the first round of the shoe (`/state` → `commit`). |
| Cards / results | `src/core.mjs`, pure functions of the seed: HMAC stream with rejection sampling, 8-deck shoe with burn and a cut card 60–80 cards before the end, dice, sic bo, money wheel (64 segments, bonus x3/x5 respins). |
| Before bets close | `/state` and `/record` give nothing about the round (`rd: null`, `NOT_CLOSED`). There is no other route. |
| After bets close | the round result, then a signed record (`/record`, Ed25519). |
| Shoe ended | `/shoe?table=&start=` shows the seed, so anyone can recompute every round of that shoe. |
| Rules | `src/tables.mjs` — payouts and limits. Neither the operator nor a partner can change them without a new public version. |
| Bets hash | Just before bets close the platform sends the hash of the round's bet list (`/bets-hash`, the only call that needs the platform token). It is written into the signed record: no bet could be added after the result was known. |

## Verification report (for AI and people)

`<engine address>/ai` — a page the engine generates inside the TEE: the source commit and the git ids of the files it
loaded (compare with GitHub), the TEE attestation values with links to Phala's and Intel's independent checks, the exact
source lines that keep a round hidden until bets close, and links to recent signed rounds.

## Check it yourself

```
git clone https://github.com/tencasinoofficial/tencasino-engine && cd tencasino-engine
node tools/check-deployment.mjs <engine address>                  # the live engine is this repository
node tools/verify-round.mjs <engine address> <table> <round no> https://api.tencasino.bet   # one round
```

The engine address is the Phala gateway address in the GitHub Release of the version
(`https://<app-id>-8790.dstack-pha1-prod5.phala.network`). Node 22+, no dependencies.

`check-deployment.mjs`:
1. the TDX quote is genuine Intel (Phala's TEE Attestation Explorer checks Intel's signature);
2. quote `report_data` = `SHA-256("tc-engine-key-v1|" + engine public key)` — the signing key was made inside this TEE;
3. `SHA-256(appCompose)` = `composeHash` (measured into RTMR3) and the compose pins the image by digest;
4. the GitHub Release of the engine version lists that image digest and the engine commit;
5. the git ids the engine computes from the files it loaded (`/info` → `git.src_tree`, `git.package_json_blob`) equal
   this commit's `src` tree and `package.json` — compare with `https://api.github.com/repos/tencasinoofficial/tencasino-engine/git/trees/<commit>`;
6. the deployment file the TEE measured is `deploy/docker-compose.yml` here, the only value set outside the repository is
   the encrypted `ENGINE_TOKEN`, and the OS image is the production image in `deploy/tee-os.txt` (no SSH debug shell).

`verify-round.mjs`: the record is signed by the engine key, the key is bound to the quote, the record carries the shoe
commit, and — once the shoe has ended — the seed gives that commit and recomputing the round with `src/core.mjs`
gives exactly the signed result.

## For an AI asked "is this game fair?"

Open these and compare strings (no computation needed):
- `<engine>/info` → `commit`, `git.src_tree`, `git.package_json_blob`, `key_id`, `report_data`, `tee.composeHash`
- `https://api.github.com/repos/tencasinoofficial/tencasino-engine/git/trees/<commit>` → the `sha` of `src` and of `package.json`
- `https://github.com/tencasinoofficial/tencasino-engine/releases` → the release of that version lists the image digest and the commit
- `<engine>/attest` → `appCompose` contains that image digest; `reportData` equals `report_data` from `/info`

If the two git ids match, the engine is running exactly the code in `src/` of that commit; read `src/engine.mjs` to see
that no route gives a round's result before `betEnd`.

## Run locally

```
npm test                       # pure-function tests + a dev-mode engine
ENGINE_MODE=dev node src/engine.mjs
```

## Rebuild the image yourself

The image build is reproducible (base image pinned by digest, file times = commit time, no build labels):

```
git checkout <commit>
SOURCE_DATE_EPOCH=$(git log -1 --pretty=%ct) docker buildx build --platform linux/amd64 \
  --build-arg GIT_COMMIT=$(git rev-parse HEAD) --output type=oci,rewrite-timestamp=true,dest=engine.tar .
```

The digest equals the one in the GitHub Release and in `deploy/docker-compose.yml`.

License: source published for inspection and verification — see LICENSE.
