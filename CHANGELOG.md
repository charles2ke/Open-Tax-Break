# Changelog

Notable changes are recorded here. Releases use semantic version tags and a corresponding GitHub
Release; update this file before tagging a release.

## Unreleased

### Security

- Stop automatic OAuth linking to existing accounts, revoke logged-out JWTs, and remove public
  first-user admin promotion.
- Recompute validated saved tax calculations on the server and disable Form 26AS retrieval until
  taxpayer authorization is verified.
- Add baseline API security headers and database readiness checks.

### Maintenance

- Update and pin workspace dependencies, add npm audit and CodeQL CI checks, and configure
  Dependabot updates.
