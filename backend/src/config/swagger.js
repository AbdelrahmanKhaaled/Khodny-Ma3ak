import swaggerUi from 'swagger-ui-express';
import { COMMON_SCHEMAS } from './openapi.helpers.js';

/** Module OpenAPI fragments are merged here as modules are implemented (module.swagger.js). */
/** Merge module fragments ({ tags, paths, schemas }) from module.swagger.js files. */
export function buildOpenApiDocument({ modules = [], modulePaths = {}, moduleSchemas = {} } = {}) {
  for (const m of modules) {
    Object.assign(modulePaths, m.paths ?? {});
    Object.assign(moduleSchemas, m.schemas ?? {});
  }
  const moduleTags = modules.flatMap((m) => m.tags ?? []);
  const errorBody = { $ref: '#/components/schemas/ErrorResponse' };
  return {
    openapi: '3.0.3',
    info: {
      title: 'Khodny Maak API',
      version: '0.3.0',
      description: 'Phase 03: identity, authentication, RBAC, master data, audit. Errors use { success:false, message, error:{ code, details? }, requestId }.',
    },
    servers: [{ url: '/api/v1' }],
    tags: [{ name: 'System', description: 'Liveness and readiness' }, ...moduleTags],
    paths: {
      '/health': {
        get: {
          tags: ['System'],
          summary: 'Process liveness',
          description: 'Reports that the process is running. Does not touch the database.',
          responses: { 200: { description: 'Alive', content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } } } } },
        },
      },
      '/readiness': {
        get: {
          tags: ['System'],
          summary: 'Readiness (database connectivity)',
          description: 'Runs a read-only SELECT 1. Returns 503 when the database is unavailable or not configured.',
          responses: {
            200: { description: 'Ready', content: { 'application/json': { schema: { $ref: '#/components/schemas/ReadinessResponse' } } } },
            503: { description: 'Not ready', content: { 'application/json': { schema: errorBody } } },
          },
        },
      },
      ...modulePaths,
    },
    components: {
      schemas: {
        HealthResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            message: { type: 'string' },
            data: { type: 'object', properties: { status: { type: 'string', example: 'ok' }, uptimeSeconds: { type: 'number' } } },
            requestId: { type: 'string' },
          },
        },
        ReadinessResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            message: { type: 'string' },
            data: {
              type: 'object',
              properties: {
                status: { type: 'string', enum: ['ready', 'degraded'] },
                checks: {
                  type: 'object',
                  properties: {
                    database: { type: 'string', enum: ['up', 'down'] },
                    cache: { type: 'string', enum: ['up', 'down', 'disabled'] },
                    queue: { type: 'string', enum: ['up', 'down', 'disabled'] },
                  },
                },
              },
            },
            requestId: { type: 'string' },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            message: { type: 'string' },
            error: {
              type: 'object',
              properties: { code: { type: 'string' }, details: { type: 'array', items: { type: 'object' } } },
            },
            requestId: { type: 'string' },
          },
        },
        ...COMMON_SCHEMAS,
        ...moduleSchemas,
      },
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from /auth/* (15 min default). Sessions are re-checked on every request.' } },
    },
  };
}

export function mountSwagger(app, env, docs = {}) {
  if (!env.SWAGGER_ENABLED) return;
  const document = buildOpenApiDocument(docs);
  app.get('/api/docs.json', (_req, res) => res.json(document));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'Khodny Maak API' }));
}