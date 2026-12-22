const express = require("express");
const {
  createPendingBulkMessage,
  getAllBulkMessages,
  getBulkMessageById,
  rejectBulkMessage,
  approveAndSendBulkMessage,
  getBulkRecipientCount,
} = require("../modules/user_model/admin_user/bulkMessage.controller");
const authmiddleware = require("../middlewares/auth");
const requireAuthorizer = require("../middlewares/requireAuthorizer");
const router = express.Router();

// Queue new blast as Pending (does NOT send emails)
router.post("/bulk-message", authmiddleware, createPendingBulkMessage);
//COUNT THE REQUESTED 
router.get("/bulk-message/count", authmiddleware, getBulkRecipientCount);

// Fetch all messages + audit trail (sent by, approved/rejected by, content, status)
router.get("/bulk-message", authmiddleware, getAllBulkMessages);

// Fetch single message detail
router.get("/bulk-message/:id", authmiddleware, getBulkMessageById);

// Reject a Pending message
router.patch(
  "/bulk-message/:id/reject",
  authmiddleware,
  requireAuthorizer, // optional role check

  rejectBulkMessage,
);

router.post(
  "/bulk-message/:id/approve",
  authmiddleware,
  requireAuthorizer,

  approveAndSendBulkMessage,
);

module.exports = router;
