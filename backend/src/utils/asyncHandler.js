/** Express 5 forwards rejected promises, but this keeps sync throws and rejections on one path. */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve().then(() => fn(req, res, next)).catch(next);
};