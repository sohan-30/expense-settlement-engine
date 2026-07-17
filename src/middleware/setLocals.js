export const setLocals = (req, res, next) => {
    res.locals.currentUser = req.user || null;
    res.locals.isAuthenticated = req.isAuthenticated();
    // currentPath lets templates highlight active nav items without inline URL comparisons
    res.locals.currentPath = req.path;
    // Flash messages (connect-flash)
    if (req.flash) {
        res.locals.error = req.flash('error');
        res.locals.success = req.flash('success');
    }
    next();
};
