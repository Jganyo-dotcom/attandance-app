const { connections } = require("../config/db");
const UserSchema = require("../models/user.model"); // adjust path if needed

const requireAuthorizer = async (req, res, next) => {
  try {
    // Ensure authmiddleware ran first
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized. Please log in." });
    }

    // Fast path: if you ever include `added` in the JWT payload later, it's still verified against DB below
    const Users =
      connections.Main.models.User ||
      connections.Main.model("User", UserSchema);

    const user = await Users.findById(userId).select("added name email").lean();

    if (!user) {
      return res.status(401).json({ message: "User account not found." });
    }

    if (user.added !== "authorizer") {
      return res.status(403).json({
        message: "Access denied. Only an authorizer can approve or reject messages.",
      });
    }

    // Keep req.user enriched with latest name/email/added for audit logs
    req.user.added = user.added;
    if (!req.user.name && user.name) req.user.name = user.name;
    if (!req.user.email && user.email) req.user.email = user.email;

    next();
  } catch (error) {
    console.error("Authorizer middleware error:", error);
    return res
      .status(500)
      .json({ message: "Failed to verify authorizer permissions." });
  }
};

module.exports = requireAuthorizer;