import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';

const DATABASE_ID = 'ai-studio-4723f5ad-ff23-4f04-8eb3-f9b012a46710';
const ALLOWED_ROLES = ['platform_admin', 'researcher'];

export const config = { maxDuration: 60 };

function getAdminApp() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured.');
  const serviceAccount = JSON.parse(raw);
  return getApps()[0] || initializeApp({
    credential: cert({
      projectId: serviceAccount.project_id,
      clientEmail: serviceAccount.client_email,
      privateKey: String(serviceAccount.private_key || '').replace(/\\n/g, '\n')
    }),
    projectId: serviceAccount.project_id
  });
}

function parseJsonResponse(raw: string) {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned);
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'خدمة التقييم الذكي غير مهيأة. أضف GEMINI_API_KEY إلى متغيرات بيئة Vercel.'
      });
    }

    const authorization = String(req.headers.authorization || '');
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) return res.status(401).json({ success: false, error: 'يلزم تسجيل الدخول أولاً.' });

    const adminApp = getAdminApp();
    const auth = getAuth(adminApp);
    const db = getFirestore(adminApp, DATABASE_ID);
    const decoded = await auth.verifyIdToken(token, true);
    const profileSnapshot = await db.collection('users').doc(decoded.uid).get();
    if (!profileSnapshot.exists) return res.status(403).json({ success: false, error: 'ملف المحكم غير موجود.' });

    const profile = profileSnapshot.data()!;
    if (!ALLOWED_ROLES.includes(String(profile.role)) || profile.status !== 'active') {
      return res.status(403).json({ success: false, error: 'التقييم التلقائي متاح للباحث أو مدير المنصة فقط.' });
    }

    const submissionId = String(req.body?.submissionId || '').trim();
    const project = req.body?.project || {};
    if (!submissionId || submissionId.length > 220) {
      return res.status(400).json({ success: false, error: 'معرّف التسليم غير صالح.' });
    }

    const submissionRef = db.collection('submissions').doc(submissionId);
    const submissionSnapshot = await submissionRef.get();
    if (!submissionSnapshot.exists) {
      return res.status(404).json({ success: false, error: 'التسليم غير موجود في قاعدة البيانات.' });
    }

    const submission = submissionSnapshot.data()!;
    if (!['submitted', 'evaluated'].includes(String(submission.status))) {
      return res.status(409).json({ success: false, error: 'لا يمكن تقييم مسودة لم يتم تسليمها بعد.' });
    }
    if (submission.evaluatorId) {
      return res.status(409).json({ success: false, error: 'هذا المشروع لديه تقييم بشري معتمد بالفعل؛ لن نستبدله بالتقييم الآلي.' });
    }
    if (String(project.id || '') !== String(submission.projectId || '')) {
      return res.status(400).json({ success: false, error: 'بيانات المشروع لا تطابق معرّف التسليم.' });
    }

    const criteria = Array.isArray(project.rubricCriteria) ? project.rubricCriteria : [];
    const weightTotal = criteria.reduce((sum: number, item: any) => sum + Number(item?.weight || 0), 0);
    if (!criteria.length || criteria.length > 12 || Math.abs(weightTotal - 100) > 0.01
      || criteria.some((item: any) => !item?.id || !item?.title || !Number.isFinite(Number(item.weight)) || Number(item.weight) <= 0)) {
      return res.status(400).json({ success: false, error: 'معايير الروبرك غير مكتملة أو أن مجموع أوزانها لا يساوي 100%.' });
    }

    const code = String(submission.code || '').slice(0, 30000);
    const analysis = String(submission.problemAnalysisText || '').slice(0, 10000);
    const design = String(submission.solutionDesignText || '').slice(0, 10000);
    const testReport = String(submission.testReportText || '').slice(0, 10000);
    if (!code.trim()) {
      return res.status(422).json({ success: false, error: 'لا يوجد كود برمجي كافٍ لتقييم الأداء.' });
    }

    const projectContext = {
      title: String(project.title || '').slice(0, 300),
      problemStatement: String(project.problemStatement || '').slice(0, 8000),
      objectives: Array.isArray(project.objectives) ? project.objectives.slice(0, 20) : [],
      targetSkills: Array.isArray(project.targetSkills) ? project.targetSkills.slice(0, 30) : [],
      requirements: Array.isArray(project.requirements) ? project.requirements.slice(0, 30) : [],
      testCases: Array.isArray(project.testCases) ? project.testCases.slice(0, 20) : [],
      rubricCriteria: criteria.map((criterion: any) => ({
        id: String(criterion.id),
        title: String(criterion.title),
        weight: Number(criterion.weight),
        description: String(criterion.description || ''),
        levels: Array.isArray(criterion.levels) ? criterion.levels.map((level: any) => ({
          score: Number(level.score),
          label: String(level.label || ''),
          description: String(level.description || '')
        })) : []
      }))
    };

    const model = process.env.GEMINI_EVALUATION_MODEL || 'gemini-3.7-flash';
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `قيّم مشروع برمجة Python التالي تقييمًا تربويًا أوليًا وفق الروبرك المرفق. أخرج JSON صالحًا فقط دون Markdown.
قواعد إلزامية:
1) قيّم الأدلة الموجودة فعلًا في التسليم فقط، ولا تفترض أن الطالب نفذ شيئًا لم يقدّم عليه دليلًا.
2) أعطِ لكل معيار درجة صحيحة من 1 إلى 4 وفق مستويات الروبرك، مع تبرير محدد.
3) أدرج evidence مقتطفات قصيرة حرفية من تسليم الطالب أو اكتب "لا يوجد دليل كافٍ في التسليم"؛ لا تختلق اقتباسات.
4) لا تعتبر مجرد وجود حالة status=submitted دليلًا على الأداء.
5) معيار الاختبار: افحص تقرير الطالب وحالات الاختبار المرفقة منطقيًا، لكن لا تدّعِ تشغيل الكود أو اجتياز اختبارات فعلية؛ لم يتم تشغيل الكود في بيئة تنفيذ.
6) إذا غاب التحليل أو التصميم أو تقرير الاختبار، قيّم المعيار المرتبط به على الأدلة المتاحة فقط واذكر النقص.
7) لا تمنح الدرجة القصوى إلا عند وجود أدلة قوية تغطي متطلبات المشروع.
8) اكتب التغذية الراجعة بالعربية، بنبرة بناءة، ولا تكشف الحل الكامل للطالب.
9) أخرج عنصرًا واحدًا لكل criterion id دون زيادة أو نقصان.

شكل JSON المطلوب:
{
  "criteria": [
    {
      "id": "criterion_id",
      "score": 1,
      "reasoning": "سبب الدرجة",
      "evidence": ["دليل مقتبس حرفيًا أو وصف لعدم وجود دليل"],
      "improvement": ["خطوة تطوير محددة"]
    }
  ],
  "overallFeedback": "تغذية راجعة عامة",
  "strengths": ["نقطة قوة مثبتة"],
  "improvementAreas": ["نقطة تحتاج تطويرًا"],
  "confidence": "low أو medium أو high"
}

بيانات المهمة والروبرك:
${JSON.stringify(projectContext)}

تسليم الطالب:
تحليل المشكلة:
${analysis || 'لم يقدم الطالب تحليلًا مكتوبًا.'}

تصميم الحل:
${design || 'لم يقدم الطالب تصميمًا مكتوبًا.'}

تقرير الاختبار:
${testReport || 'لم يقدم الطالب تقرير اختبار.'}

كود Python:
\`\`\`python
${code}
\`\`\`
`;

    const generated = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.1
      }
    });

    const rawText = generated.text || '';
    const parsed = parseJsonResponse(rawText);
    if (!Array.isArray(parsed.criteria)) {
      throw new Error('AI response did not include rubric criteria.');
    }

    const aiRubricScores: Record<string, number> = {};
    const aiCriterionFeedback: Record<string, { reasoning: string; evidence: string[]; improvement: string[] }> = {};
    for (const criterion of projectContext.rubricCriteria) {
      const item = parsed.criteria.find((entry: any) => String(entry?.id) === criterion.id);
      const score = Number(item?.score);
      if (!Number.isInteger(score) || score < 1 || score > 4) {
        throw new Error(`AI response contains an invalid score for ${criterion.id}.`);
      }
      aiRubricScores[criterion.id] = score;
      aiCriterionFeedback[criterion.id] = {
        reasoning: String(item.reasoning || 'لم يقدم النموذج تبريرًا كافيًا.').slice(0, 1500),
        evidence: Array.isArray(item.evidence) ? item.evidence.map((value: unknown) => String(value).slice(0, 500)).slice(0, 5) : [],
        improvement: Array.isArray(item.improvement) ? item.improvement.map((value: unknown) => String(value).slice(0, 500)).slice(0, 5) : []
      };
    }

    const aiTotalScore = Math.round(projectContext.rubricCriteria.reduce(
      (sum: number, criterion: any) => sum + (aiRubricScores[criterion.id] / 4) * criterion.weight,
      0
    ));

    const evaluation = {
      aiRubricScores,
      aiCriterionFeedback,
      aiTotalScore,
      aiFeedback: String(parsed.overallFeedback || '').slice(0, 5000),
      aiStrengths: Array.isArray(parsed.strengths) ? parsed.strengths.map((value: unknown) => String(value).slice(0, 500)).slice(0, 8) : [],
      aiImprovementAreas: Array.isArray(parsed.improvementAreas) ? parsed.improvementAreas.map((value: unknown) => String(value).slice(0, 500)).slice(0, 8) : [],
      aiConfidence: ['low', 'medium', 'high'].includes(String(parsed.confidence)) ? String(parsed.confidence) : 'low',
      aiEvaluationStatus: 'pending_review',
      aiEvaluatedAt: new Date().toISOString(),
      aiEvaluationModel: model,
      aiEvaluationVersion: 'python-rubric-v1',
      aiEvaluationLimitations: [
        'هذا تقييم آلي أولي يحتاج مراجعة المحكم قبل اعتماده بحثيًا.',
        'لم يتم تشغيل الكود داخل بيئة تنفيذ؛ تقييم صحة التنفيذ استدلالي من الكود وحالات الاختبار المقدمة.'
      ]
    };

    await submissionRef.set(evaluation, { merge: true });

    return res.status(200).json({
      success: true,
      submissionId,
      evaluation
    });
  } catch (error: any) {
    console.error('[AI_PROJECT_EVALUATION_FAILED]', error?.code, error?.message, error?.stack);
    return res.status(500).json({
      success: false,
      error: error?.message?.includes('JSON') || error?.message?.includes('AI response')
        ? 'تعذر استخراج بطاقة تقييم صالحة من النموذج. أعد المحاولة.'
        : 'تعذر تقييم المشروع تلقائيًا. راجع إعدادات Gemini وسجلات الخادم.'
    });
  }
}
