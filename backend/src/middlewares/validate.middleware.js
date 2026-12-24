import { ApiError } from '../utils/ApiError.js';

/**
 * validate({ body, query, params }) with Zod schemas.
 * Parsed (coerced, stripped) values are exposed on req.validated; originals are untouched.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part]);
      if (result.success) validated[part] = result.data;
      else details.push(...result.error.issues.map((i) => ({ in: part, path: i.path.join('.'), message: i.message })));
    }
    if (details.length) return next(ApiError.validation(details));
    req.validated = validated;
    return next();
  };
}