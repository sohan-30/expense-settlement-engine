/**
 * Auth Controller (Placeholder)
 * Handles registration, login, logout, and profile fetching.
 */

export const register = async (req, res, next) => {
  try {
    // TODO: Implement registration logic
    res.status(201).json({ message: 'User registered' });
  } catch (err) {
    next(err);
  }
};

export const login = (req, res) => {
  // Authentication handled by passport middleware before this point
  res.status(200).json({ message: 'Logged in successfully', user: req.user });
};

export const logout = (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    res.status(200).json({ message: 'Logged out successfully' });
  });
};

export const getMe = (req, res) => {
  res.status(200).json({ user: req.user });
};
