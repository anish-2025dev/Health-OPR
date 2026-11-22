# infrastructure

- `docker/postgres-init`: creates the app role for the **local development** database
  (`docker-compose.yml` at the repository root is for local and Codespaces development only).
- The production deployment (one Oracle Cloud VM) lives in [`deploy/oracle`](../deploy/oracle); see
  [docs/deployment/oracle-cloud.md](../docs/deployment/oracle-cloud.md).
