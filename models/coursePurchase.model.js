import mongoose from "mongoose";

const coursePurchaseSchema = new mongoose.Schema(
  {
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    amount: {
      type: Number,
      required: true, // Store in paise (e.g., 49900 for ₹499)
      min: 0,
    },
    currency: {
      type: String,
      default: "INR",
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed"],
      default: "pending",
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true,
    },
    paymentId: {
      type: String,
      unique: true,
      sparse: true, // Allows multiple docs with null/undefined before payment completes
    },
    razorpaySignature: {
      type: String,
    },
  },
  { timestamps: true }
);

// Fast lookup when checking course access + prevents duplicate completed purchases
coursePurchaseSchema.index(
  { userId: 1, courseId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "completed" },
  }
);

export const CoursePurchase = mongoose.model("CoursePurchase", coursePurchaseSchema);