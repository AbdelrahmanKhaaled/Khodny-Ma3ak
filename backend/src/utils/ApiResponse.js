/** Standard response envelope: { success, message, data, meta?, requestId }. */
export const ApiResponse = {
  ok(res, data = null, { message = 'OK', meta, status = 200 } = {}) {
    const body = { success: true, message, data, requestId: res.req?.id };
    if (meta) body.meta = meta;
    return res.status(status).json(body);
  },
  created(res, data = null, message = 'Created') {
    return ApiResponse.ok(res, data, { message, status: 201 });
  },
  error(res, { status, message, code, details }) {
    const error = { code };
    if (details) error.details = details;
    return res.status(status).json({ success: false, message, error, requestId: res.req?.id });
  },
};