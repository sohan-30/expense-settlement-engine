/**
 * Global Error Handling Middleware
 * Catches all errors and formats them consistently for the client.
 */
export const errorHandler = (err, req, res, next) => {
  console.error(err.stack);
  
  const status = err.status || 500;
  const message = err.message || 'Internal Server Error';
  
  // Do not expose stack traces in production
  const response = {
    error: {
      message,
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
    }
  };
  
  res.status(status).json(response);
};
