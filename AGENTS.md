# AGENTS.md

This file provides shared repository guidance for agent tools that read AGENTS.md.

## Repository Facts

Use this section for durable repo-specific facts that agents repeatedly need. Prefer facts stored here over re-deriving them with shell commands on every task.

Keep only stable, reviewable metadata here. Do not store secrets, credentials, or ephemeral runtime state.

- Canonical GitHub repo: `markcallen/novnc-desktop`
- Default branch: `main`
- Primary package manager: `pnpm` (v10, see `packageManager` in `package.json`)
- Version-file locations: `.nvmrc` (Node v25), `package.json` (`packageManager`)
- Canonical config files: `ansible.cfg`, `playwright.config.ts`, `eslint.config.mjs`, `.prettierrc`, `.ansible-lint`, `.yamllint`
- Primary CI workflows: `.github/workflows/lint.yml`, `.github/workflows/ansible-lint.yml`
- Primary release/publish workflow: `.github/workflows/publish.yml` (version bump, tag, and GitHub Release; no package registry publish)
- Preferred commands: `pnpm run lint`, `pnpm run prettier`, `pnpm run test:unit`, `pnpm test` (provisioned smoke host), `ansible-lint`, `yamllint .`
- Coverage threshold: N/A (Node unit tests and Playwright smoke/E2E tests; no unit test coverage gate)
- Generated/protected paths (do not edit): `.smoke-state/`, `.smoke-artifacts/`, `.smoke-keys/`, `pnpm-lock.yaml`, `node_modules/`

Update this section when those facts change. If live runtime state is required, discover it separately instead of treating it as a durable repo fact.

## Repository Tooling Decisions

These project decisions take precedence over generic generated setup rules:

- Keep the existing Husky hooks in `.husky/`. Extend those hooks when local checks change; do not introduce `pre-commit` solely because a generated rule recommends it.
- Use the existing Node built-in runner for `pnpm run test:unit` and Playwright for `pnpm test`. The smoke suite needs a provisioned host. Do not add Jest, Vitest, `test:coverage`, or a 50% coverage gate solely to satisfy a generated default.
- The smoke path provisions a real EC2 host with Terraform and Ansible; do not add Docker Compose smoke infrastructure solely to satisfy a generated default.
- Molecule is not part of the current Ansible validation path. Use the existing `ansible-lint`, `yamllint`, and smoke checks; add Molecule only if role-level scenarios are deliberately introduced.

## AMI Operations

- Verify the AWS account before remote AMI operations. This repository's AMIs are owned by account `819363892004`; AMI IDs and public/private state are regional.
- List all owned noVNC AMIs with `bash scripts/list-amis.sh`. It prints one table, newest first, across `us-east-1`, `us-east-2`, `us-west-1`, `us-west-2`, and `ca-central-1`. Set `REGIONS` to override that list. The script needs AWS CLI and `jq`.
- Use `scripts/cleanup-amis.sh` one region at a time. Preview all private AMIs with `bash scripts/cleanup-amis.sh --region us-east-1 --environment all --private --dry-run`. This includes older private AMIs without tags.
- Preview public AMI cleanup with `bash scripts/cleanup-amis.sh --region us-east-1 --environment all --public --keep 2 --dry-run`. With `--public`, `--keep 2` retains the two newest public AMIs **in that region**, across variants. Run the same command for each target region. Remove `--dry-run` only for an authorized deletion; the script prompts, deregisters selected AMIs, and deletes their snapshots. Never use `--environment all` alone when the intent is public-only or private-only cleanup.
- For an authorized **public AMI build**, default to `scripts/build-ami-multi-region.sh --public`, with the full target region list specified explicitly:

  ```bash
  REGIONS='us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1' \
    bash scripts/build-ami-multi-region.sh --public --dry-run
  REGIONS='us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1' \
    bash scripts/build-ami-multi-region.sh --public
  ```

  The script builds Elementary in the primary region and copies it to the others. Its built-in default covers only `us-east-1`, `us-east-2`, and `us-west-2`, so set `REGIONS` when all five are intended. `scripts/build-ami.sh` and `pnpm build:ami:public` are single-region commands; use them only when the task explicitly calls for one region.

## Verification Chain

This repository uses a three-level chain so agents can answer "is requirement X
verified?" without re-running the full test suite.

### Level 1 — Requirements (`PRD.md`)

`PRD.md` contains an **Acceptance Criteria** section. Each criterion has a
stable ID (`AC-TLS-01`, `AC-AUTH-03`, etc.) and states the observable outcome
that constitutes "working." Requirements are grouped under TLS, Auth, Desktop,
and Elementary.

### Level 2 — Tests (`smoke/tests/`)

Each Playwright test pushes one or more requirement annotations inside its body:

```typescript
test.info().annotations.push({ type: 'requirement', description: 'AC-TLS-01' });
```

To find which test covers a given AC, search the codebase:

```bash
grep -r "AC-TLS-01" smoke/
```

### Level 3 — Evidence (`.smoke-artifacts/verification.json`)

After every `pnpm test` run, `smoke/verification-reporter.ts` (a custom
Playwright reporter) writes `.smoke-artifacts/verification.json`. This file is
the ground truth for whether the provisioned system is verified.

**Example manifest:**

```json
{
  "timestamp": "2026-05-19T17:00:00Z",
  "commit": "d75c566",
  "ami_id": "ami-0abc1234",
  "variant": "elementary",
  "overall": "pass",
  "criteria": {
    "AC-TLS-01": {
      "status": "pass",
      "test": "nginx > HTTPS endpoint responds",
      "file": "smoke/tests/nginx.spec.ts"
    },
    "AC-TLS-02": {
      "status": "pass",
      "test": "nginx > HTTP redirects to HTTPS with 301",
      "file": "smoke/tests/nginx.spec.ts"
    },
    "AC-AUTH-03": {
      "status": "pass",
      "test": "desktop > access URL exchanges token for cookie and redirects to vnc.html",
      "file": "smoke/tests/desktop.spec.ts"
    }
  }
}
```

**How to read `overall`:**

- `"pass"` — all criteria that ran passed; the system is verified for this AMI
  and commit.
- `"fail"` — at least one criterion failed; the system is **not** verified.
- A criterion with `"status": "skip"` was conditionally skipped (e.g.
  elementary-only tests on an openbox host); this does not affect `overall`.

### Workflow for agents

1. Read `PRD.md` → understand what each AC requires.
2. Read `.smoke-artifacts/verification.json` → check `overall` and per-criterion
   status for the current AMI and commit.
3. If `verification.json` does not exist or is stale (commit mismatch), the
   system has not been verified; run the smoke suite:
   ```bash
   pnpm infra:up          # or infra:ami for an existing AMI
   pnpm provision:elementary   # or appropriate variant
   pnpm test
   ```
4. If a criterion fails, grep for its ID in `smoke/tests/` to find the test,
   then read the test to understand what observable behavior is broken.

### What the verification chain does NOT cover

- AMI build correctness (packer) — a green `verification.json` implies the
  AMI was built correctly (services are running), but does not confirm which
  Packer run produced it.
- Idempotency (NFR-1) — not tested by the smoke suite; re-run the Ansible
  playbook manually to verify.
- Let's Encrypt certificate acquisition (FR-4.2) — requires a real domain;
  smoke tests use self-signed certs only.

---

## Installed agent rules

Created by Ballast. Do not edit this section.

### Repository Tool Policy

- Check `.rulesrc.json` `tools` before adding, installing, or running language tooling.
- Configured tools: ansible=ansible-lint; terraform=tfenv,tflint,trivy; typescript=pnpm,corepack.
- For TypeScript commands, prefer `pnpm`/`pnpm exec` over `npm`/`npx` when the command is project-scoped.

Read and follow these rule files in `.codex/rules/` when they apply:

- `.codex/rules/common/local-dev-autonomy.md` — Rules for common/local-dev-autonomy
- `.codex/rules/common/local-dev-badges.md` — Rules for common/local-dev-badges
- `.codex/rules/common/local-dev-env.md` — Rules for common/local-dev-env
- `.codex/rules/common/local-dev-license.md` — Rules for common/local-dev-license
- `.codex/rules/common/docs.md` — Rules for common/docs
- `.codex/rules/common/cicd.md` — Rules for common/cicd
- `.codex/rules/common/git-hooks.md` — Rules for common/git-hooks
- `.codex/rules/common/testing-process.md` — Rules for common/testing-process
- `.codex/rules/common/sdlc-tools.md` — Rules for common/sdlc-tools
- `.codex/rules/typescript/typescript-linting.md` — Rules for typescript/linting
- `.codex/rules/typescript/typescript-testing.md` — Rules for typescript/testing
- `.codex/rules/ansible/ansible-linting.md` — Rules for ansible/linting
- `.codex/rules/ansible/ansible-testing.md` — Rules for ansible/testing
- `.codex/rules/terraform/terraform-linting.md` — Rules for terraform/linting
- `.codex/rules/terraform/terraform-testing.md` — Rules for terraform/testing

## Installed skills

Created by Ballast. Do not edit this section.

Read and use these skill files in `.codex/skills/` when they are relevant:

- `.codex/skills/github-health-check/SKILL.md` — run a comprehensive GitHub repository health check covering CI status, code quality, branch hygiene, and repo configuration
- `.codex/skills/ballast-audit/SKILL.md` — audit a Ballast installation for stale, unowned, oversized, and irrelevant rules and skills, and report the narrowest config that still covers the repository
