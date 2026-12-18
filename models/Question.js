// models/Question.js
const mongoose = require('mongoose');

const questionItemSchema = new mongoose.Schema(
  {
    questionText: { type: String, required: true },
    options: [{ type: String, required: true }],
    correctAnswer: { type: String, required: true }
  },
  { _id: true }
);

const questionFileSchema = new mongoose.Schema(
  {
    topic: { type: String, required: true, trim: true },
    uploadedBy: { type: String, required: true, lowercase: true, trim: true },
    testId: { type: mongoose.Schema.Types.ObjectId, ref: 'Test', default: null },
    questions: [questionItemSchema]
  },
  { timestamps: true }
);

// Fast lookups by admin + topic and by testId
questionFileSchema.index({ uploadedBy: 1, topic: 1, testId: 1 });
questionFileSchema.index({ testId: 1 });

// Explicitly bind to the single 'questions' collection
module.exports = mongoose.models.Question || mongoose.model('Question', questionFileSchema, 'questions');