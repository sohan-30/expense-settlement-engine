/**
 * Server Entry Point
 * Starts the Express application.
 */
import app from './app.js';
import { config } from './config/env.js';

const startServer = () => {
  try {
    app.listen(config.port, () => {
      console.log(`Server is running in ${config.env} mode on port ${config.port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
};

startServer();
