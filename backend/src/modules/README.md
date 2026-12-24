# Modules

Each directory is reserved for one business module and currently contains only a `.gitkeep`. Create the files below **when the module is implemented**, not earlier. See `docs/architecture/ARCHITECTURE.md`.

```
<module>/
  module.routes.js      HTTP wiring
  module.controller.js  thin controllers
  module.service.js     business rules and transactions
  module.repository.js  database access (the only file that touches the module's tables)
  module.validation.js  Zod schemas
  module.swagger.js     OpenAPI fragment
  index.js              public interface; the only import other modules may use
```
Cross-module calls: public service interface or domain events (transactional outbox). Never import another module's repository. Pass a transaction context (`tx`) through public methods when an operation must be atomic across modules.
