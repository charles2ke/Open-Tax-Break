# Contributing

## Development setup

Use Node.js 22 or newer and npm 10 or newer. From the repository root, install the locked workspace
dependencies:

```bash
npm ci
```

## Validate changes

The server imports the built tax-engine package, so build it before running the root test script:

```bash
npm run build --workspace=packages/tax-engine
npm run lint
npm run lint --workspace=client
npm test
npm run build
npm audit --audit-level=high
```

The pull-request CI workflow runs the lint, test, build, and dependency-audit checks. Include
focused tests for behavior changes and avoid committing build output, local databases, `.env` files,
or credentials.

## Pull requests

Keep changes focused, describe user-visible behavior and security implications, and link related
issues. Do not include real taxpayer information in tests, screenshots, logs, or issue comments.
