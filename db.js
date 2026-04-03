/**
 * ============================================================
 *  Perfect in Math — Database Layer v2.0  (db.js)
 *  Powered by Firebase Firestore + Storage.
 *  All methods are async (return Promises).
 * ============================================================
 */

import { db, storage } from './firebase.js';
import {
  collection, doc, getDoc, getDocs, addDoc, setDoc,
  updateDoc, deleteDoc, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  ref as storageRef, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

const PimDB = (() => {

  /* ─────────────────────────────────────────
   *  COLLECTION NAMES
   * ───────────────────────────────────────── */
  const C = {
    STUDENTS        : 'students',
    LESSONS         : 'lessons',
    HOMEWORK        : 'homework',
    SUBMISSIONS     : 'submissions',
    PURCHASES       : 'purchases',
    VIEWS           : 'views',
    PROGRESS        : 'progress',
    EXAMS           : 'exams',
    EXAM_SUBMISSIONS: 'exam_submissions',
    ASSISTANTS      : 'assistants',
    SETTINGS        : 'settings',
  };

  const SESSION_KEY = 'pim_session'; // kept in sessionStorage (browser-only, OK)

  /* ─────────────────────────────────────────
   *  ADMIN CREDENTIALS  (hardcoded / secret)
   * ───────────────────────────────────────── */
  const ADMIN = {
    email   : 'perfect123@gmail.com',
    password: 'math2026',
    role    : 'admin',
    name    : 'مدير النظام',
  };

  /* ─────────────────────────────────────────
   *  HELPERS
   * ───────────────────────────────────────── */
  function _generateId(prefix = 'STU') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  }

  async function _getAll(col) {
    const snap = await getDocs(collection(db, col));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  async function _getById(col, id) {
    const snap = await getDoc(doc(db, col, id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() };
  }

  async function _set(col, id, data) {
    await setDoc(doc(db, col, id), data, { merge: true });
  }

  async function _delete(col, id) {
    await deleteDoc(doc(db, col, id));
  }

  /* ─────────────────────────────────────────
   *  STUDENTS  (CRUD)
   * ───────────────────────────────────────── */
  const Students = {

    getAll: () => _getAll(C.STUDENTS),

    getById: (id) => _getById(C.STUDENTS, id),

    async getByEmail(email) {
      const q = query(collection(db, C.STUDENTS), where('email', '==', email.toLowerCase()));
      const snap = await getDocs(q);
      if (snap.empty) return null;
      const d = snap.docs[0];
      return { id: d.id, ...d.data() };
    },

    async getByStatus(status) {
      const q = query(collection(db, C.STUDENTS), where('status', '==', status));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async register({ firstName, midName, lastName, email, password, phone, guardianPhone, photo, stage, grade }) {
      const existing = await Students.getByEmail(email);
      if (existing) return { success: false, message: 'هذا البريد الإلكتروني مسجل مسبقاً' };

      const id = _generateId('STU');
      const student = {
        id,
        firstName    : firstName.trim(),
        midName      : midName.trim(),
        lastName     : lastName.trim(),
        fullName     : [firstName, midName, lastName].map(n => n.trim()).join(' '),
        email        : email.toLowerCase().trim(),
        password,
        phone        : phone.trim(),
        guardianPhone: guardianPhone.trim(),
        photo        : photo ?? null,
        stage,
        grade,
        balance      : 0,
        status       : 'pending',
        registeredAt : new Date().toISOString(),
        approvedAt   : null,
        rejectedAt   : null,
      };

      await setDoc(doc(db, C.STUDENTS, id), student);
      return { success: true, message: 'تم التسجيل بنجاح', student };
    },

    async updateBalance(id, amount) {
      const student = await Students.getById(id);
      if (!student) return { success: false, message: 'الطالب غير موجود' };
      const newBalance = (student.balance || 0) + Number(amount);
      await updateDoc(doc(db, C.STUDENTS, id), { balance: newBalance });
      return { success: true, message: `تم ${amount >= 0 ? 'إضافة' : 'خصم'} الرصيد بنجاح`, student: { ...student, balance: newBalance } };
    },

    async approve(id) {
      const student = await Students.getById(id);
      if (!student) return { success: false, message: 'الطالب غير موجود' };
      await updateDoc(doc(db, C.STUDENTS, id), {
        status    : 'approved',
        approvedAt: new Date().toISOString(),
        rejectedAt: null,
      });
      return { success: true, message: 'تم قبول الطالب' };
    },

    async reject(id) {
      const student = await Students.getById(id);
      if (!student) return { success: false, message: 'الطالب غير موجود' };
      await updateDoc(doc(db, C.STUDENTS, id), {
        status    : 'rejected',
        rejectedAt: new Date().toISOString(),
        approvedAt: null,
      });
      return { success: true, message: 'تم رفض الطالب' };
    },

    async delete(id) {
      await _delete(C.STUDENTS, id);
      return { success: true, message: 'تم حذف الطالب' };
    },

    async counts() {
      const all = await Students.getAll();
      return {
        total   : all.length,
        pending : all.filter(s => s.status === 'pending').length,
        approved: all.filter(s => s.status === 'approved').length,
        rejected: all.filter(s => s.status === 'rejected').length,
      };
    },
  };

  /* ─────────────────────────────────────────
   *  ASSISTANTS (CRUD — admin only)
   * ───────────────────────────────────────── */
  const Assistants = {
    getAll: () => _getAll(C.ASSISTANTS),
    getById: (id) => _getById(C.ASSISTANTS, id),

    async add({ name, email, password }) {
      const all = await Assistants.getAll();
      if (all.some(a => a.email === email.trim().toLowerCase()))
        return { success: false, message: 'هذا البريد الإلكتروني مستخدم بالفعل' };

      const id = _generateId('AST');
      const a = {
        id,
        name     : name.trim(),
        email    : email.trim().toLowerCase(),
        password,
        createdAt: new Date().toISOString(),
      };
      await setDoc(doc(db, C.ASSISTANTS, id), a);
      return { success: true, message: 'تم إضافة المساعد بنجاح', assistant: a };
    },

    async delete(id) {
      await _delete(C.ASSISTANTS, id);
      return { success: true };
    },
  };

  /* ─────────────────────────────────────────
   *  AUTH
   * ───────────────────────────────────────── */
  const Auth = {

    async login(email, password) {
      const e = email.trim().toLowerCase();
      const p = password;

      // Admin check (hardcoded)
      if (e === ADMIN.email && p === ADMIN.password) {
        const session = { role: 'admin', email: e, name: ADMIN.name };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        return { success: true, role: 'admin', message: 'مرحباً بك مدير النظام' };
      }

      // Assistant check
      const assistants = await Assistants.getAll();
      const assistant = assistants.find(a => a.email === e && a.password === p);
      if (assistant) {
        const session = { role: 'assistant', email: e, name: assistant.name, id: assistant.id };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        return { success: true, role: 'assistant', message: 'مرحباً ' + assistant.name };
      }

      // Student check
      const student = await Students.getByEmail(e);
      if (!student || student.password !== p) {
        return { success: false, role: null, message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' };
      }
      if (student.status === 'pending') {
        return { success: false, role: 'pending', message: 'حسابك لا يزال قيد المراجعة. يرجى الانتظار.' };
      }
      if (student.status === 'rejected') {
        return { success: false, role: 'rejected', message: 'عذراً، تم رفض حسابك. تواصل مع الإدارة.' };
      }

      const session = {
        role     : 'student',
        email    : e,
        id       : student.id,
        name     : student.fullName,
        firstName: student.firstName,
        stage    : student.stage,
        grade    : student.grade,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      return { success: true, role: 'student', message: 'مرحباً ' + student.firstName, student };
    },

    getSession() {
      try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) ?? null; }
      catch { return null; }
    },

    logout() {
      sessionStorage.removeItem(SESSION_KEY);
    },

    requireRole(role, redirectTo = 'index.html') {
      const session = Auth.getSession();
      const allowed = Array.isArray(role) ? role : [role];
      if (!session || !allowed.includes(session.role)) {
        window.location.href = redirectTo;
        return false;
      }
      return true;
    },
  };

  /* ─────────────────────────────────────────
   *  LESSONS  (CRUD — admin only)
   * ───────────────────────────────────────── */
  const Lessons = {

    getAll: () => _getAll(C.LESSONS),
    getById: (id) => _getById(C.LESSONS, id),

    async getByGrade(stage, grade) {
      const q = query(collection(db, C.LESSONS), where('stage', '==', stage), where('grade', '==', grade));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async getByStage(stage) {
      const q = query(collection(db, C.LESSONS), where('stage', '==', stage));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async add({ title, description, stage, grade, videoUrl, pdfUrl, fileData, fileName, fileType, order, maxViews, activeDays, price }) {
      if (!title || !title.trim()) return { success: false, message: 'عنوان الدرس مطلوب' };
      if (!stage)                   return { success: false, message: 'المرحلة الدراسية مطلوبة' };
      if (!grade)                   return { success: false, message: 'الصف الدراسي مطلوب' };

      const now  = new Date();
      const mv   = parseInt(maxViews)   || 0;
      const ad   = parseInt(activeDays) || 0;
      const expiresAt = ad > 0
        ? new Date(now.getTime() + ad * 24 * 60 * 60 * 1000).toISOString()
        : null;

      const allForGrade = await Lessons.getByGrade(stage, grade);
      const id = _generateId('LES');
      const lesson = {
        id,
        title      : title.trim(),
        description: (description || '').trim(),
        stage, grade,
        videoUrl   : (videoUrl  || '').trim(),
        pdfUrl     : (pdfUrl    || '').trim(),
        fileData   : fileData   || null,  // base64 for small PDF/image
        fileName   : fileName   || null,
        fileType   : fileType   || null,
        maxViews   : mv,
        activeDays : ad,
        expiresAt,
        price      : Number(price) || 0,
        order      : order ?? allForGrade.length + 1,
        createdAt  : now.toISOString(),
      };

      await setDoc(doc(db, C.LESSONS, id), lesson);
      return { success: true, message: 'تم إضافة الدرس بنجاح', lesson };
    },

    isExpired(lesson) {
      if (!lesson.expiresAt) return false;
      return new Date() > new Date(lesson.expiresAt);
    },

    async delete(id) {
      const lesson = await Lessons.getById(id);
      if (!lesson) return { success: false, message: 'الدرس غير موجود' };

      // Delete from Storage if it has a stored video URL
      if (lesson.storageVideoPath) {
        try {
          await deleteObject(storageRef(storage, lesson.storageVideoPath));
        } catch (e) { /* ignore if already deleted */ }
      }

      await _delete(C.LESSONS, id);

      // Clean up views for this lesson
      const viewsSnap = await getDocs(query(collection(db, C.VIEWS), where('lessonId', '==', id)));
      for (const d of viewsSnap.docs) await deleteDoc(d.ref);

      return { success: true, message: 'تم حذف الدرس' };
    },

    async counts() {
      const all = await Lessons.getAll();
      return {
        total      : all.length,
        primary    : all.filter(l => l.stage === 'primary').length,
        preparatory: all.filter(l => l.stage === 'preparatory').length,
        secondary  : all.filter(l => l.stage === 'secondary').length,
      };
    },
  };

  /* ─────────────────────────────────────────
   *  VIDEO STORAGE  (Firebase Storage instead of IndexedDB)
   * ───────────────────────────────────────── */
  const VideoDB = {
    /** Upload a video File/Blob; returns { downloadURL, path } */
    async save(id, blob) {
      const path = `videos/${id}`;
      const r = storageRef(storage, path);
      await uploadBytes(r, blob);
      const downloadURL = await getDownloadURL(r);
      return { downloadURL, path };
    },

    /** Get download URL only (no blob download needed — use URL directly) */
    async getURL(path) {
      try {
        return await getDownloadURL(storageRef(storage, path));
      } catch { return null; }
    },

    async delete(path) {
      if (!path) return;
      try { await deleteObject(storageRef(storage, path)); } catch { /* ignore */ }
    },
  };

  /* ─────────────────────────────────────────
   *  PURCHASES (Student/Lesson transactions)
   * ───────────────────────────────────────── */
  const Purchases = {

    getAll: () => _getAll(C.PURCHASES),

    async getByStudent(studentId) {
      const q = query(collection(db, C.PURCHASES), where('studentId', '==', studentId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async hasPurchased(studentId, lessonId) {
      const lesson = await Lessons.getById(lessonId);
      if (lesson && (Number(lesson.price) || 0) === 0) return true; // FREE
      const q = query(collection(db, C.PURCHASES),
        where('studentId', '==', studentId),
        where('lessonId', '==', lessonId));
      const snap = await getDocs(q);
      return !snap.empty;
    },

    async buy(studentId, lessonId) {
      const lesson = await Lessons.getById(lessonId);
      if (!lesson) return { success: false, message: 'الدرس غير موجود' };
      if (await Purchases.hasPurchased(studentId, lessonId))
        return { success: true, message: 'تم شراء هذا الدرس مسبقاً' };

      const student = await Students.getById(studentId);
      if (!student) return { success: false, message: 'الطالب غير موجود' };

      const price = Number(lesson.price) || 0;
      if (price > (student.balance || 0))
        return { success: false, message: 'رصيدك غير كافٍ لشراء هذا الدرس' };

      await Students.updateBalance(studentId, -price);

      const id = _generateId('PUR');
      await setDoc(doc(db, C.PURCHASES, id), {
        id, studentId, lessonId, price,
        date: new Date().toISOString(),
      });

      return { success: true, message: 'تم شراء الدرس بنجاح' };
    },
  };

  /* ─────────────────────────────────────────
   *  VIEWS  (per-student per-lesson tracking)
   * ───────────────────────────────────────── */
  const Views = {

    _docId: (studentId, lessonId) => `${studentId}__${lessonId}`,

    async get(studentId, lessonId) {
      const snap = await getDoc(doc(db, C.VIEWS, Views._docId(studentId, lessonId)));
      if (!snap.exists()) return { count: 0, firstAt: null, lastAt: null };
      return snap.data();
    },

    async canView(studentId, lesson) {
      if (Lessons.isExpired(lesson))
        return { allowed: false, reason: 'انتهت مدة الدرس ولم يعد متاحاً' };

      if (!(await Purchases.hasPurchased(studentId, lesson.id)))
        return { allowed: false, reason: 'يرجى شراء الدرس أولاً لتتمكن من المشاهدة', type: 'buy' };

      const mv = parseInt(lesson.maxViews) || 0;
      if (mv === 0) return { allowed: true, reason: '' };

      const rec = await Views.get(studentId, lesson.id);
      if (rec.count >= mv)
        return { allowed: false, reason: `لقد استنفدت الحد الأقصى للمشاهدة (${mv} مرات)` };

      return { allowed: true, reason: '' };
    },

    async recordEntry(studentId, lessonId) {
      const id  = Views._docId(studentId, lessonId);
      const now = new Date().toISOString();
      const snap = await getDoc(doc(db, C.VIEWS, id));

      if (!snap.exists()) {
        const data = { count: 0, firstAt: now, lastAt: now, lastCountAt: null, studentId, lessonId };
        await setDoc(doc(db, C.VIEWS, id), data);
        return data;
      }
      await updateDoc(doc(db, C.VIEWS, id), { lastAt: now });
      return snap.data();
    },

    async incrementFairly(studentId, lessonId) {
      const id  = Views._docId(studentId, lessonId);
      const snap = await getDoc(doc(db, C.VIEWS, id));
      if (!snap.exists()) return { success: false };

      const data = snap.data();
      const now  = new Date();
      const lastCountAt = data.lastCountAt ? new Date(data.lastCountAt) : null;
      const minsDiff = lastCountAt ? (now.getTime() - lastCountAt.getTime()) / 60000 : 999;

      if (minsDiff >= 30) {
        const newCount = (data.count || 0) + 1;
        await updateDoc(doc(db, C.VIEWS, id), {
          count      : newCount,
          lastCountAt: now.toISOString(),
        });
        return { success: true, count: newCount };
      }
      return { success: false, reason: 'grace_period' };
    },

    async getForLesson(lessonId) {
      const q = query(collection(db, C.VIEWS), where('lessonId', '==', lessonId));
      const snap = await getDocs(q);
      return snap.docs.map(d => d.data());
    },

    async reset(studentId, lessonId) {
      await deleteDoc(doc(db, C.VIEWS, Views._docId(studentId, lessonId)));
    },
  };

  /* ─────────────────────────────────────────
   *  PROGRESS (Watch percentage tracking)
   * ───────────────────────────────────────── */
  const Progress = {

    _docId: (sid, lid) => `${sid}__${lid}`,

    async get(studentId, lessonId) {
      const snap = await getDoc(doc(db, C.PROGRESS, Progress._docId(studentId, lessonId)));
      if (!snap.exists()) return 0;
      return snap.data().pct || 0;
    },

    async set(studentId, lessonId, pct) {
      const id  = Progress._docId(studentId, lessonId);
      const snap = await getDoc(doc(db, C.PROGRESS, id));
      const current = snap.exists() ? (snap.data().pct || 0) : 0;
      if (pct > current) {
        await setDoc(doc(db, C.PROGRESS, id), {
          studentId, lessonId,
          pct: Math.min(100, Math.round(pct)),
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }
    },
  };

  /* ─────────────────────────────────────────
   *  SETTINGS  (site-wide config)
   * ───────────────────────────────────────── */
  const Settings = {
    _defaults: {
      siteName       : 'Perfect in Math',
      theme          : 'dark',
      instaPayId     : 'username@instapay',
      whatsappContact: '+201234567890',
    },

    async get() {
      const snap = await getDoc(doc(db, C.SETTINGS, 'main'));
      if (!snap.exists()) return { ...Settings._defaults };
      return { ...Settings._defaults, ...snap.data() };
    },

    async set(patch) {
      const current = await Settings.get();
      await setDoc(doc(db, C.SETTINGS, 'main'), { ...current, ...patch });
    },
  };

  /* ─────────────────────────────────────────
   *  HOMEWORK (Interactive assignments)
   * ───────────────────────────────────────── */
  const Homework = {
    getAll: () => _getAll(C.HOMEWORK),
    getById: (id) => _getById(C.HOMEWORK, id),

    async getByGrade(stage, grade) {
      const q = query(collection(db, C.HOMEWORK),
        where('stage', '==', stage),
        where('grade', '==', grade));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async add({ title, description, stage, grade, questions, activeDays, lessonId }) {
      if (!title || !title.trim()) return { success: false, message: 'عنوان الواجب مطلوب' };

      const id = _generateId('HW');
      const hw = {
        id,
        title      : title.trim(),
        description: (description || '').trim(),
        stage, grade,
        questions  : questions || [],
        lessonId   : lessonId || null,
        createdAt  : new Date().toISOString(),
        expiresAt  : activeDays
          ? new Date(Date.now() + parseInt(activeDays) * 86400000).toISOString()
          : null,
      };

      await setDoc(doc(db, C.HOMEWORK, id), hw);
      return { success: true, message: 'تم إضافة الواجب بنجاح', homework: hw };
    },

    isExpired(hw) {
      if (!hw.expiresAt) return false;
      return new Date() > new Date(hw.expiresAt);
    },

    async delete(id) {
      await _delete(C.HOMEWORK, id);
      // Clean up submissions for this homework
      const q = query(collection(db, C.SUBMISSIONS), where('homeworkId', '==', id));
      const snap = await getDocs(q);
      for (const d of snap.docs) await deleteDoc(d.ref);
      return { success: true, message: 'تم حذف الواجب' };
    },

    async counts() {
      const all = await Homework.getAll();
      return {
        total      : all.length,
        primary    : all.filter(h => h.stage === 'primary').length,
        preparatory: all.filter(h => h.stage === 'preparatory').length,
        secondary  : all.filter(h => h.stage === 'secondary').length,
      };
    },
  };

  /* ─────────────────────────────────────────
   *  SUBMISSIONS (Student homework responses)
   * ───────────────────────────────────────── */
  const Submissions = {
    getAll: () => _getAll(C.SUBMISSIONS),

    async getByStudent(studentId) {
      const q = query(collection(db, C.SUBMISSIONS), where('studentId', '==', studentId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async getByHomework(homeworkId) {
      const q = query(collection(db, C.SUBMISSIONS), where('homeworkId', '==', homeworkId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async add({ studentId, homeworkId, answers }) {
      const hw = await Homework.getById(homeworkId);
      if (hw && Homework.isExpired(hw))
        return { success: false, message: 'انتهى الوقت المخصص لهذا الواجب' };

      // Check if already submitted → update
      const existing = await Submissions.getByStudent(studentId);
      const prev = existing.find(s => s.homeworkId === homeworkId);

      const id  = prev ? prev.id : _generateId('SUB');
      const sub = {
        id, studentId, homeworkId, answers,
        submittedAt: new Date().toISOString(),
      };

      await setDoc(doc(db, C.SUBMISSIONS, id), sub);
      return { success: true, message: 'تم تسليم الواجب بنجاح', submission: sub };
    },

    async updateAnswer(subId, qIndex, grade) {
      const snap = await getDoc(doc(db, C.SUBMISSIONS, subId));
      if (!snap.exists()) return { success: false, message: 'التسليم غير موجود' };
      const data   = snap.data();
      const answers = [...data.answers];
      const idx    = answers.findIndex(a => a.qIndex === qIndex);
      if (idx === -1) return { success: false, message: 'الإجابة غير موجودة' };
      answers[idx] = { ...answers[idx], grade };
      await updateDoc(doc(db, C.SUBMISSIONS, subId), { answers });
      return { success: true, message: 'تم تحديث التقييم' };
    },
  };

  /* ─────────────────────────────────────────
   *  EXAMS (Timed assessments)
   * ───────────────────────────────────────── */
  const Exams = {
    getAll: () => _getAll(C.EXAMS),
    getById: (id) => _getById(C.EXAMS, id),

    async getByGrade(stage, grade) {
      const q = query(collection(db, C.EXAMS),
        where('stage', '==', stage),
        where('grade', '==', grade));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(e => !Exams.isExpired(e));
    },

    isExpired(exam) {
      if (!exam.expiresAt) return false;
      return new Date() > new Date(exam.expiresAt);
    },

    async add({ title, stage, grade, questions, durationMins, activeHours }) {
      const id = _generateId('EXM');
      const exam = {
        id,
        title       : (title || 'اختبار جديد').trim(),
        stage, grade,
        questions   : questions || [],
        durationMins: parseInt(durationMins) || 30,
        createdAt   : new Date().toISOString(),
        expiresAt   : activeHours
          ? new Date(Date.now() + parseInt(activeHours) * 3600000).toISOString()
          : null,
      };
      await setDoc(doc(db, C.EXAMS, id), exam);
      return { success: true, message: 'تم إضافة الاختبار بنجاح', exam };
    },

    async delete(id) {
      await _delete(C.EXAMS, id);
      const q = query(collection(db, C.EXAM_SUBMISSIONS), where('examId', '==', id));
      const snap = await getDocs(q);
      for (const d of snap.docs) await deleteDoc(d.ref);
      return { success: true };
    },
  };

  /* ─────────────────────────────────────────
   *  EXAM SUBMISSIONS
   * ───────────────────────────────────────── */
  const ExamSubmissions = {
    getAll: () => _getAll(C.EXAM_SUBMISSIONS),

    async getByStudent(studentId) {
      const q = query(collection(db, C.EXAM_SUBMISSIONS), where('studentId', '==', studentId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },

    async add({ studentId, examId, answers, score }) {
      const id = _generateId('ESUB');
      const sub = {
        id, studentId, examId, answers, score,
        submittedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, C.EXAM_SUBMISSIONS, id), sub);
      return { success: true };
    },
  };

  /* ─────────────────────────────────────────
   *  SEED  (first-run demo data)
   * ───────────────────────────────────────── */
  async function seed() {
    const all = await Students.getAll();
    if (all.length > 0) return; // already seeded

    const demos = [
      {
        id: 'STU_DEMO1', firstName: 'أحمد',  midName: 'محمود', lastName: 'السيد',
        fullName: 'أحمد محمود السيد', email: 'ahmed@student.com', password: '123456',
        phone: '01012345678', guardianPhone: '01112345678', photo: null,
        stage: 'secondary', grade: 'الصف الثالث الثانوي',
        balance: 0, status: 'pending',
        registeredAt: new Date(Date.now() - 7_200_000).toISOString(), approvedAt: null, rejectedAt: null,
      },
      {
        id: 'STU_DEMO2', firstName: 'سارة', midName: 'علي', lastName: 'حسن',
        fullName: 'سارة علي حسن', email: 'sara@student.com', password: '123456',
        phone: '01198765432', guardianPhone: '01298765432', photo: null,
        stage: 'preparatory', grade: 'الصف الثاني الإعدادي',
        balance: 0, status: 'pending',
        registeredAt: new Date(Date.now() - 14_400_000).toISOString(), approvedAt: null, rejectedAt: null,
      },
      {
        id: 'STU_DEMO3', firstName: 'محمد', midName: 'كريم', lastName: 'عمر',
        fullName: 'محمد كريم عمر', email: 'moh@student.com', password: '123456',
        phone: '01511223344', guardianPhone: '01011223344', photo: null,
        stage: 'secondary', grade: 'الصف الأول الثانوي',
        balance: 100, status: 'approved',
        registeredAt: new Date(Date.now() - 86_400_000).toISOString(),
        approvedAt: new Date(Date.now() - 43_200_000).toISOString(), rejectedAt: null,
      },
    ];

    for (const s of demos) {
      await setDoc(doc(db, C.STUDENTS, s.id), s);
    }
    console.info('[PimDB] Demo data seeded to Firestore ✅');
  }

  /* ─────────────────────────────────────────
   *  PUBLIC API
   * ───────────────────────────────────────── */
  return {
    Students, Auth, Assistants, Lessons, VideoDB,
    Purchases, Views, Progress, Settings,
    Homework, Submissions, Exams, ExamSubmissions,
    seed,
  };

})();

// Make PimDB globally available (for inline scripts in HTML)
window.PimDB = PimDB;
export default PimDB;

