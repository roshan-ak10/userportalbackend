// Force the server timezone to Indian Standard Time
process.env.TZ = 'Asia/Kolkata';
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const xlsx = require('xlsx');

const memoryUpload = multer({ storage: multer.memoryStorage() }); 
const dns = require('dns');                     
dns.setDefaultResultOrder('ipv4first');

const bcrypt = require('bcryptjs');
const cors = require('cors');
require('dotenv').config();

const Test = require('./models/Test');
const Question = require('./models/Question'); // Single 'questions' collection
const SessionLog = require('./models/SessionLog');
const User = require('./models/User'); 
const Result = require('./models/Result');
const OTP = require('./models/OTP');

// --- UPDATED ATTEMPT LOG MODEL (Supports Anti-Cheat Heartbeats) ---
const attemptSchema = new mongoose.Schema({
  testId: String,
  studentEmail: String,
  forcedEndTime: Date,
  status: { type: String, default: 'in-progress' },
  lastActiveAt: { type: Date, default: Date.now },
  violationFlag: { type: Boolean, default: false },
  violationReason: String
});
const AttemptLog = mongoose.models.AttemptLog || mongoose.model('AttemptLog', attemptSchema);
// ------------------------------------------------------------------

const app = express();
app.use(express.json());
app.use(cors());

// --- ADMIN AUTHORIZATION & ISOLATION MIDDLEWARE ---
const verifyAdmin = async (req, res, next) => {
  try {
    const rawEmail =
      req.headers['x-admin-email'] ||
      req.query?.adminEmail ||
      req.body?.adminEmail ||
      req.body?.createdBy;

    const adminEmail = rawEmail ? String(rawEmail).toLowerCase().trim() : '';

    if (!adminEmail) {
      return res.status(401).json({ error: "Admin SASTRA ID is required." });
    }

    const adminUser = await User.findOne({ email: adminEmail });
    if (!adminUser || adminUser.role !== 'admin') {
      return res.status(403).json({ error: "Access denied. Admin privileges required." });
    }

    req.adminEmail = adminUser.email.toLowerCase().trim();
    req.adminName = adminUser.name;
    next();
  } catch (error) {
    console.error("ADMIN VERIFICATION ERROR:", error);
    res.status(500).json({ error: "Failed to verify admin privileges." });
  }
};

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log("Connected to MongoDB");
    
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

    // --- ANTI-CHEAT BACKGROUND MONITOR ---
    setInterval(async () => {
      const twentySecondsAgo = new Date(Date.now() - 20000);
      try {
        const deadSessions = await AttemptLog.find({
          status: 'in-progress',
          lastActiveAt: { $lt: twentySecondsAgo }
        });

        for (const session of deadSessions) {
          console.log(`[ANTI-CHEAT] Auto-submitting abandoned test for ${session.studentEmail}`);
          session.status = 'submitted';
          session.violationFlag = true; 
          session.violationReason = 'App forcefully closed, backgrounded, or network disconnected';
          await session.save();
        }
      } catch (error) {
        console.error('Error processing dead sessions:', error);
      }
    }, 30000);

  })
  .catch(err => console.error("MongoDB connection error:", err));

// =========================================================================
// AUTHENTICATION & USER MANAGEMENT
// =========================================================================
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api/users', async (req, res) => {
  try {
    const allUsers = await User.find({}, '-password'); 
    res.status(200).json(allUsers);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

app.post('/api/send-otp', async (req, res) => {
  const { email } = req.body;
  try {
    const domain = email.split('@')[1];
    const allowedTestEmails = ['roshankrishnaraj10@gmail.com'];
    if (domain !== 'sastra.ac.in' && domain !== 'src.sastra.ac.in' && !allowedTestEmails.includes(email.toLowerCase().trim())) {
      return res.status(400).json({ error: "Access restricted. Please use your official university email ID." });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(400).json({ error: "An account with this email already exists." });

    const generatedOTP = Math.floor(100000 + Math.random() * 900000).toString();

    await OTP.findOneAndDelete({ email }); 
    const newOTP = new OTP({ email, otp: generatedOTP });
    await newOTP.save();

    const scriptUrl = "https://script.google.com/macros/s/AKfycbzO-QawDwPgLgJPJxWKLbrS0xCnPiXAZ1b0phRt_S7aWfUBJOCWMpPcunlsUft5BU4/exec"; 

    const emailResponse = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        to: email,
        subject: "Your Registration OTP FOR SASTRATESTPORTAL (TESTING)",
        html: `<h2>Your Verification Code</h2>
               <p>Use the following 6-digit code to complete your registration. This code will expire in 5 minutes.</p>
               <h1 style="color: #007bff; letter-spacing: 5px;">${generatedOTP}</h1>`
      })
    });

    const emailResult = await emailResponse.json();

    if (emailResult.error) {
      console.error("GOOGLE SCRIPT ERROR:", emailResult.error);
      return res.status(500).json({ error: "Failed to send email via Google Apps Script." });
    }

    res.status(200).json({ message: "OTP sent successfully!" });
  } catch (error) {
    console.error("OTP ERROR:", error);
    res.status(500).json({ error: "Failed to send OTP." });
  }
});

app.post('/api/verify-otp', async (req, res) => {
  const { email, otp } = req.body;
  try {
    const record = await OTP.findOne({ email, otp });
    if (!record) return res.status(400).json({ error: "Invalid or expired OTP." });
    
    await OTP.findByIdAndDelete(record._id);
    res.status(200).json({ message: "Email verified!" });
  } catch (error) {
    res.status(500).json({ error: "Failed to verify OTP." });
  }
});

app.post('/api/forgot-password-otp', async (req, res) => {
  const { email } = req.body;
  try {
    const existingUser = await User.findOne({ email });
    if (!existingUser) return res.status(404).json({ error: "No account found with this email." });

    const generatedOTP = Math.floor(100000 + Math.random() * 900000).toString();
    await OTP.findOneAndDelete({ email }); 
    const newOTP = new OTP({ email, otp: generatedOTP });
    await newOTP.save();

    const scriptUrl = "https://script.google.com/macros/s/AKfycbzO-QawDwPgLgJPJxWKLbrS0xCnPiXAZ1b0phRt_S7aWfUBJOCWMpPcunlsUft5BU4/exec"; 
    await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        to: email,
        subject: "Password Reset OTP - SASTRA Test Portal",
        html: `<h2>Password Reset Request</h2>
               <p>Use this 6-digit code to reset your password. It expires in 5 minutes.</p>
               <h1 style="color: #da2323; letter-spacing: 5px;">${generatedOTP}</h1>`
      })
    });

    res.status(200).json({ message: "Reset OTP sent successfully!" });
  } catch (error) {
    res.status(500).json({ error: "Failed to send reset OTP." });
  }
});

app.post('/api/reset-password', async (req, res) => {
  const { email, otp, newPassword } = req.body;
  try {
    const record = await OTP.findOne({ email, otp });
    if (!record) return res.status(400).json({ error: "Invalid or expired OTP." });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await User.findOneAndUpdate({ email }, { password: hashedPassword }); 
    await OTP.findOneAndDelete({ email }); 

    res.status(200).json({ message: "Password updated successfully!" });
  } catch (error) {
    res.status(500).json({ error: "Failed to reset password." });
  }
});

app.post('/api/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    
    const existingUser = await User.findOne({ email });
    if (existingUser) return res.status(400).json({ error: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = new User({ name, email, password: hashedPassword });
    await newUser.save();
    
    res.status(201).json({ message: "User created successfully!" });
  } catch (error) {
    res.status(500).json({ error: "Error signing up" });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ error: "User not found" });

    const isMatch = await bcrypt.compare(password, user.password);
    
    if (isMatch) {
      await SessionLog.deleteMany({ email: user.email });

      const newSession = new SessionLog({ userId: user._id , email: user.email });
      await newSession.save();

      return res.json({
        message: "Login successful",
        role: user.role,
        email: user.email,
        sessionId: newSession._id, 
        name: user.name
      });
    } else {
      return res.status(400).json({ error: "Invalid credentials" });
    }
  } catch (error) {
    console.error("LOGIN ERROR:", error); 
    res.status(500).json({ error: "Error logging in" });
  }
});

// --- SIDEBAR PROFILE ROUTES ---
app.get('/api/users/profile/:email', async (req, res) => {
  try {
    const user = await User.findOne({ email: req.params.email });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json({
      name: user.name,
      email: user.email,
      role: user.role,
      studentClass: user.studentClass || '',
      year: user.year || '',
      theme: user.theme || 'light'
    });
  } catch (error) {
    console.error("Profile fetch error:", error);
    res.status(500).json({ error: 'Failed to fetch user profile' });
  }
});

app.put('/api/users/update', async (req, res) => {
  try {
    const { email, studentClass, year, theme } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (studentClass !== undefined) user.studentClass = studentClass;
    if (year !== undefined) user.year = year;
    if (theme !== undefined) user.theme = theme;

    await user.save();

    res.json({ message: 'Profile updated successfully', user });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// =========================================================================
// TEST MANAGEMENT & SINGLE 'questions' COLLECTION (ADMIN ISOLATED)
// =========================================================================

// 1. Fetch ONLY topics uploaded by the logged-in admin
app.get('/api/topics', verifyAdmin, async (req, res) => {
  try {
    const topics = await Question.distinct('topic', {
      uploadedBy: req.adminEmail,
      testId: null
    });

    res.status(200).json(topics);
  } catch (error) {
    console.error("FETCH TOPICS ERROR:", error);
    res.status(500).json({ error: "Failed to fetch topics" });
  }
});

// 2. Upload Excel file: stores all rows inside one document's questions[] array
// (If the topic already exists for this admin, appends to that file's array)
app.post('/api/questions/bank/bulk', memoryUpload.single('file'), verifyAdmin, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const rawTopic = req.body?.topic;
    const topic = rawTopic ? String(rawTopic).trim() : '';
    if (!topic) return res.status(400).json({ error: "Topic is required to bank questions." });

    const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

    if (!data || data.length === 0) {
      return res.status(400).json({ error: "The uploaded Excel file is empty." });
    }

    const questionsArray = data.map(row => {
      const keys = Object.keys(row);
      return {
        questionText: String(row[keys[1]]),
        options: [
          String(row[keys[2]]),
          String(row[keys[3]]),
          String(row[keys[4]]),
          String(row[keys[5]])
        ],
        correctAnswer: String(row[keys[6]])
      };
    });

    await Question.findOneAndUpdate(
      { topic, uploadedBy: req.adminEmail, testId: null },
      { $push: { questions: { $each: questionsArray } } },
      { upsert: true, new: true }
    );

    res.json({ message: `Successfully added ${questionsArray.length} questions to '${topic}'!` });
  } catch (error) {
    console.error("BANK UPLOAD ERROR:", error);
    res.status(500).json({ error: "Failed to upload to the question bank." });
  }
});

// 3. Add a single question into the admin's topic document
app.post('/api/questions/bank/single', verifyAdmin, async (req, res) => {
  try {
    const { topic, questionText, options, correctAnswer } = req.body;

    if (!topic || !questionText || !options || options.length !== 4 || !correctAnswer) {
      return res.status(400).json({ error: "Please fill out all fields completely." });
    }

    const cleanTopic = String(topic).trim();

    await Question.findOneAndUpdate(
      { topic: cleanTopic, uploadedBy: req.adminEmail, testId: null },
      { $push: { questions: { questionText, options, correctAnswer } } },
      { upsert: true, new: true }
    );

    res.status(201).json({ message: `Question successfully added to '${cleanTopic}'!` });
  } catch (error) {
    console.error("SINGLE UPLOAD ERROR:", error);
    res.status(500).json({ error: "Failed to add manual question." });
  }
});

// 4. Generate test: slices the requested range and saves ONE test snapshot document
app.post('/api/tests/generate', verifyAdmin, async (req, res) => {
  const { testName, className, durationMinutes, activeWindowMinutes, topic, rangeStart, rangeEnd, numQuestions } = req.body;

  try {
    const cleanTopic = String(topic || '').trim();
    const startIdx = Math.max(0, parseInt(rangeStart) - 1);
    const endIdx = parseInt(rangeEnd);

    const topicFile = await Question.findOne({
      topic: cleanTopic,
      uploadedBy: req.adminEmail,
      testId: null
    });

    if (!topicFile) {
      return res.status(404).json({ error: `Topic '${cleanTopic}' not found in your account.` });
    }

    const poolQuestions = topicFile.questions.slice(startIdx, endIdx);

    if (poolQuestions.length < parseInt(numQuestions)) {
      return res.status(400).json({ error: `Only found ${poolQuestions.length} questions in your '${cleanTopic}' topic within this range.` });
    }

    const startTime = new Date();
    const endTime = new Date(startTime.getTime() + activeWindowMinutes * 60000);

    const newTest = new Test({
      testName,
      className,
      durationMinutes,
      totalQuestions: poolQuestions.length,
      randomQuestionCount: parseInt(numQuestions),
      createdBy: req.adminEmail,
      adminName: req.adminName,
      startTime,
      endTime
    });
    await newTest.save();

    await Question.create({
      topic: cleanTopic,
      uploadedBy: req.adminEmail,
      testId: newTest._id,
      questions: poolQuestions.map(q => ({
        questionText: q.questionText,
        options: q.options,
        correctAnswer: q.correctAnswer
      }))
    });

    res.status(201).json({ message: "Test created! Pool ready for randomization.", test: newTest });
  } catch (error) {
    console.error("GENERATE TEST ERROR:", error);
    res.status(500).json({ error: "Failed to generate dynamic test" });
  }
});

// Fetch all tests (active and completed) conducted by the logged-in admin
app.get('/api/tests', verifyAdmin, async (req, res) => {
  try {
    const escapedEmail = req.adminEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tests = await Test.find({
      createdBy: { $regex: `^\\s*${escapedEmail}\\s*$`, $options: 'i' }
    }).sort({ startTime: -1 });

    res.status(200).json(tests);
  } catch (error) {
    console.error("FETCH TESTS ERROR:", error);
    res.status(500).json({ error: "Failed to fetch tests" });
  }
});

// Update test settings (active tests only)
app.put('/api/tests/:id', verifyAdmin, async (req, res) => {
  try {
    const { testName, durationMinutes } = req.body;
    const updatedTest = await Test.findOneAndUpdate(
      { _id: req.params.id, createdBy: req.adminEmail },
      { testName, durationMinutes: parseInt(durationMinutes) },
      { new: true }
    );

    if (!updatedTest) {
      return res.status(403).json({ error: "Test not found or you do not have permission to edit it." });
    }

    res.status(200).json({ message: "Test updated successfully", test: updatedTest });
  } catch (error) {
    console.error("UPDATE TEST ERROR:", error);
    res.status(500).json({ error: "Failed to update test" });
  }
});

// Delete a test and all of its questions, results, and attempt logs
app.delete('/api/tests/:id', verifyAdmin, async (req, res) => {
  try {
    const testId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return res.status(400).json({ error: "Invalid test ID." });
    }

    const testObjectId = new mongoose.Types.ObjectId(testId);
    const deletedTest = await Test.findOneAndDelete({
      _id: testObjectId,
      createdBy: req.adminEmail
    });

    if (!deletedTest) {
      return res.status(403).json({ error: "Test not found or you do not have permission to delete it." });
    }

    await Promise.all([
      Question.deleteMany({ testId: testObjectId }),
      Result.deleteMany({ testId: testObjectId }),
      AttemptLog.deleteMany({ testId: String(testId) })
    ]);

    res.json({ message: "All details of the test have been deleted successfully." });
  } catch (error) {
    console.error("DELETE TEST ERROR:", error);
    res.status(500).json({ error: error.message || "Failed to delete test" });
  }
});

// =========================================================================
// EXAM TAKING & SUBMISSION (STUDENT FACING)
// =========================================================================

app.get('/api/tests/:id', async (req, res) => {
  try {
    const test = await Test.findById(req.params.id);
    if (!test) return res.status(404).json({ error: "Test not found" });
    res.status(200).json(test);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch test details" });
  }
});

app.get('/api/tests/student/:email', async (req, res) => {
  try {
    const studentEmail = req.params.email;
    const currentTime = new Date();

    const activeTests = await Test.find({ 
      startTime: { $lte: currentTime }, 
      endTime: { $gt: currentTime } 
    });

    const pastResults = await Result.find({ studentEmail });
    const takenTestIds = pastResults.map(r => r.testId.toString());
    const availableTests = activeTests.filter(test => !takenTestIds.includes(test._id.toString()));

    res.status(200).json(availableTests);
  } catch (error) {
    console.error("FETCH STUDENT TESTS ERROR:", error);
    res.status(500).json({ error: "Failed to fetch student tests" });
  }
});

app.get('/api/start-test/:testId', async (req, res) => {
  const { testId } = req.params;
  const { email } = req.query; 

  try {
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ message: "Test not found" });

    const currentTime = new Date();

    if (currentTime < test.startTime) {
      return res.status(403).json({ message: "This test has not started yet. Please wait." });
    }

    if (currentTime > test.endTime) {
      return res.status(403).json({ message: "This test has expired and is no longer available." });
    }

    // 1. Validate test questions FIRST before creating an AttemptLog
    const questionDoc = await Question.findOne({ testId });
    if (!questionDoc || !questionDoc.questions || questionDoc.questions.length === 0) {
      return res.status(404).json({ message: "No questions found for this test." });
    }

    let remainingSeconds = test.durationMinutes * 60;

    // 2. Check existing results & create/verify AttemptLog
    if (email) {
      const existingResult = await Result.findOne({ testId, studentEmail: email });
      if (existingResult) {
        return res.status(403).json({ message: "You have already completed this test. Multiple attempts are not allowed." });
      }

      let attempt = await AttemptLog.findOne({ testId, studentEmail: email });
      
      if (attempt && attempt.violationFlag) {
        return res.status(403).json({ message: "Exam locked due to academic integrity violation." });
      }

      if (!attempt) {
        attempt = new AttemptLog({
          testId,
          studentEmail: email,
          forcedEndTime: new Date(Date.now() + (test.durationMinutes * 60000)),
          status: 'in-progress',
          lastActiveAt: new Date()
        });
        await attempt.save();
      }

      const remainingMilliseconds = attempt.forcedEndTime.getTime() - Date.now();
      if (remainingMilliseconds <= 0) {
        return res.status(403).json({ message: "Your time for this exam has already expired." });
      }
      remainingSeconds = Math.floor(remainingMilliseconds / 1000);
    }

    // 3. Shuffle questions & options safely
    let allQuestions = questionDoc.questions.map(q => (q.toObject ? q.toObject() : q));
    for (let i = allQuestions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [allQuestions[i], allQuestions[j]] = [allQuestions[j], allQuestions[i]];
    }

    const limit = test.randomQuestionCount || test.totalQuestions;
    const selectedQuestions = allQuestions.slice(0, limit);

    const randomizedExam = selectedQuestions.map(q => ({
      ...q,
      options: [...q.options].sort(() => 0.5 - Math.random())
    }));

    res.status(200).json({
      _id: test._id,
      testName: test.testName,
      remainingSeconds: remainingSeconds, 
      durationMinutes: test.durationMinutes,
      questions: randomizedExam 
    });

  } catch (error) {
    console.error("START TEST ERROR:", error);
    res.status(500).json({ message: "Server error generating random test." });
  }
});

// --- HEARTBEAT ROUTE ---
app.post('/api/results/heartbeat', async (req, res) => {
  const { testId, studentEmail } = req.body;
  
  try {
    await AttemptLog.updateOne(
      { testId, studentEmail, status: 'in-progress' },
      { $set: { lastActiveAt: new Date() } }
    );
    res.status(200).send('Heartbeat received');
  } catch (error) {
    console.error("Heartbeat error:", error);
    res.status(500).send('Server error');
  }
});

// Save student result and link it to the admin who created the test
app.post('/api/results', async (req, res) => {
  const { testId, studentName, studentEmail, score, totalQuestions, answers } = req.body;

  try {
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found." });

    if (new Date() > test.endTime) {
      return res.status(403).json({ 
        error: "Test submission rejected. The strict time limit and grace period have expired." 
      });
    }

    const attempt = await AttemptLog.findOne({ testId, studentEmail });
    if (attempt) {
      const gracePeriodEnd = new Date(attempt.forcedEndTime.getTime() + 60000);
      if (new Date() > gracePeriodEnd) {
        return res.status(403).json({ 
          error: "Exam rejected. You exceeded the absolute server-enforced time limit." 
        });
      }
      attempt.status = 'submitted';
      await attempt.save();
    }

    const existingResult = await Result.findOne({ testId, studentEmail });
    if (existingResult) {
      return res.status(403).json({ 
        error: "You have already submitted this test. Duplicate submissions are not allowed." 
      });
    }

    const newResult = new Result({
      testId,
      testName: test.testName,
      conductedBy: test.createdBy,
      studentName,
      studentEmail,
      score,
      totalQuestions,
      answers
    });
    
    await newResult.save();
    res.status(201).json({ message: "Score and detailed answers saved successfully!" });
  } catch (error) {
    console.error("SAVE SCORE ERROR:", error);
    res.status(500).json({ error: "Failed to save score" });
  }
});

// TEMPORARY MIGRATION ROUTE: Syncs conductedBy on all existing results from their parent Test
app.get('/api/migrate-results', async (req, res) => {
  try {
    const allTests = await Test.find({ createdBy: { $exists: true, $ne: '' } });
    let totalUpdated = 0;

    for (const test of allTests) {
      const updateRes = await Result.updateMany(
        { testId: test._id },
        { $set: { conductedBy: test.createdBy.toLowerCase().trim() } }
      );
      totalUpdated += updateRes.modifiedCount;
    }

    res.json({
      message: `Sync complete! Updated ${totalUpdated} student result records across ${allTests.length} tests.`
    });
  } catch (error) {
    console.error("MIGRATION ERROR:", error);
    res.status(500).json({ error: "Failed to migrate results" });
  }
});

// Fetch ONLY results for tests conducted by the logged-in admin
app.get('/api/results', verifyAdmin, async (req, res) => {
  try {
    const query = { conductedBy: req.adminEmail };
    if (req.query.testId) {
      query.testId = req.query.testId;
    }

    const results = await Result.find(query)
      .populate('testId', 'testName className') 
      .sort({ submittedAt: -1 }); 
      
    res.status(200).json(results);
  } catch (error) {
    console.error("FETCH RESULTS ERROR:", error);
    res.status(500).json({ error: "Failed to fetch results" });
  }
});