# Security controls

This repository builds a browser-accessible desktop as an Ansible role and an
EC2 AMI. A public HTTPS endpoint accepts a time-limited access URL; local
Terraform creates paid smoke-test infrastructure; Packer can publish AMIs to
other AWS accounts. Treat access URLs, Terraform state, SSH keys, and AWS
credentials as sensitive.

## Boundaries and access

- Nginx terminates TLS and uses `auth_request` to protect the desktop. Its
  `/generate` route is denied externally; the auth service listens on localhost.
  See `roles/nginx/templates/novnc.conf.j2`, `roles/auth/files/novnc-auth.py`,
  and the boundary diagram in `PRD.md`.
- The auth service verifies signed tokens and expiration before setting an
  HttpOnly cookie. Tokens and access URLs are bearer credentials until expiry;
  keep them out of tickets, logs, and shared command output. The default
  certificate is self-signed; use the documented certbot path for trusted TLS.
- The signing secret is created on the instance with mode `0600` by
  `roles/auth/tasks/main.yml`. The auth service runs under its own user. The
  smoke host's Terraform state, variables, SSH keys, and verification artifacts
  are ignored by Git; keep those files in access-controlled local storage.
- Verify the AWS account and region before AMI operations. Review the dry-run
  output before a public build or cleanup; public builds and AMI deletion need
  explicit authorization. `AGENTS.md` records the account and commands.

## Dependencies and verification

- `.github/dependabot.yml` tracks GitHub Actions, npm, and Terraform provider
  updates. `pnpm-lock.yaml` and `smoke/ec2/.terraform.lock.hcl` pin resolved
  dependencies. Packer selects Canonical's Ubuntu AMI by owner ID in
  `packer.pkr.hcl`.
- Pull-request CI runs TypeScript lint, formatting, unit tests, Ansible lint,
  YAML lint, and Ansible syntax checks. Run `pnpm run lint`, `pnpm run prettier`,
  `pnpm run test:unit`, `ansible-lint`, and `yamllint .` locally as needed.
- `smoke/tests/` covers TLS, access control, service health, and desktop
  behavior on a provisioned host. `PRD.md` maps tests to acceptance criteria.
  `.smoke-artifacts/verification.json` records results for a specific commit
  and AMI; it must not be treated as current evidence after either changes.
- Before changing Packer or Terraform, check `packer fmt -check`,
  `packer validate`, `terraform fmt -check`, and `terraform validate` in the
  relevant directory. For shell changes, run
  `shellcheck -x -P smoke/scripts -S warning scripts/*.sh smoke/scripts/*.sh examples/*.sh`.
  Validation and a dry run do not prove a published AMI or deployed desktop is
  safe; use the provisioned smoke path for that evidence.

## Release, recovery, and monitoring

- `.github/workflows/publish.yml` creates source tags and GitHub Releases.
  AMI publication is a separate authorized operation. Keep known-good AMIs
  available while testing a replacement; the cleanup procedure can retain the
  two newest public AMIs per region. Use the earlier known-good AMI ID for a
  launch rollback and test it in that region.
- Review Dependabot alerts and upstream Ubuntu, Ansible collection, Packer
  plugin, and Python package updates before rebuilding an AMI. There is no
  scheduled AMI rebuild or runtime vulnerability monitor configured here.
- Limit logs and diagnostic artifacts to operational data. Do not record token
  URLs, cookies, signing secrets, Terraform state, SSH keys, or AWS credentials.
  Collect service status through the smoke checks and systemd when debugging a
  test instance.

## Smoke artifact retention

- Keep screenshots, videos, traces, and HTML reports in `.smoke-artifacts/`,
  `test-results/`, or `playwright-report/` for at most seven days after a test
  run. The person who ran the test removes them after reviewing the failure,
  or by that deadline. These directories may contain captured desktop content.
- Keep `.smoke-artifacts/verification.json` while it is the current evidence
  for its recorded commit and AMI. Replace it with the next run's manifest, or
  remove it when that AMI is retired. A manifest for another commit or AMI is
  stale evidence even if the file is still present.
- Artifact expiry is a manual responsibility; the repository does not yet
  enforce it automatically. Limit local access to the test operator and avoid
  copying these files into issue comments or public CI artifacts.
