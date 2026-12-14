import React from 'react';
import { BarChart3, Download, Printer, Info, Award, Brain, Users } from 'lucide-react';
import { UserProfile, ProjectSubmission } from '../../types/schema';
import {
  calculateDescriptiveStats,
  calculatePairedTTest,
  calculateIndependentTTest,
  generateSPSSCSV,
  downloadCSV
} from '../../utils/statistics';

interface StatisticalReportViewProps {
  students: UserProfile[];
  submissions: ProjectSubmission[];
}

const formatValue = (value: number, suffix = '') =>
  Number.isFinite(value) ? `${value.toFixed(2)}${suffix}` : '—';

const formatStats = (values: number[]) => calculateDescriptiveStats(values);

export const StatisticalReportView: React.FC<StatisticalReportViewProps> = ({
  students = [],
  submissions = []
}) => {
  const individualStudents = students.filter(student => student.experimentalGroup === 'individual_group');
  const collaborativeStudents = students.filter(student => student.experimentalGroup === 'collaborative_group');

  const pairedStudents = students.filter(student =>
    typeof student.preTestScore === 'number' && typeof student.postTestScore === 'number'
  );
  const individualPre = individualStudents.filter(student => typeof student.preTestScore === 'number').map(student => student.preTestScore as number);
  const collaborativePre = collaborativeStudents.filter(student => typeof student.preTestScore === 'number').map(student => student.preTestScore as number);
  const individualPost = individualStudents.filter(student => typeof student.postTestScore === 'number').map(student => student.postTestScore as number);
  const collaborativePost = collaborativeStudents.filter(student => typeof student.postTestScore === 'number').map(student => student.postTestScore as number);

  const getStudentSubmissions = (student: UserProfile) => submissions.filter(submission =>
    student.role === 'student_collaborative' && student.teamId
      ? submission.teamId === student.teamId
      : submission.studentId === student.id
  );
  const getHumanSkillScore = (student: UserProfile): number | undefined => {
    const scores = getStudentSubmissions(student)
      .filter(submission => submission.status === 'evaluated' && typeof submission.totalScore === 'number')
      .map(submission => Number(submission.totalScore));
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : undefined;
  };
  const getAiSkillScore = (student: UserProfile): number | undefined => {
    const scores = getStudentSubmissions(student)
      .filter(submission => typeof submission.aiTotalScore === 'number')
      .map(submission => Number(submission.aiTotalScore));
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : undefined;
  };
  const individualHumanSkills = individualStudents.map(getHumanSkillScore).filter((score): score is number => typeof score === 'number');
  const collaborativeHumanSkills = collaborativeStudents.map(getHumanSkillScore).filter((score): score is number => typeof score === 'number');
  const allAiScores = submissions.filter(submission => typeof submission.aiTotalScore === 'number').map(submission => Number(submission.aiTotalScore));

  const getEngagementScore = (student: UserProfile): number | undefined => {
    const engagement = student.engagementScore;
    if (!engagement?.submittedAt) return undefined;
    if (typeof engagement.percentage === 'number') return engagement.percentage;
    if (typeof engagement.totalScore === 'number') return engagement.totalScore;
    return undefined;
  };
  const individualEngagement = individualStudents.map(getEngagementScore).filter((score): score is number => typeof score === 'number');
  const collaborativeEngagement = collaborativeStudents.map(getEngagementScore).filter((score): score is number => typeof score === 'number');

  const preStatsIndividual = formatStats(individualPre);
  const preStatsCollaborative = formatStats(collaborativePre);
  const postStatsIndividual = formatStats(individualPost);
  const postStatsCollaborative = formatStats(collaborativePost);
  const skillStatsIndividual = formatStats(individualHumanSkills);
  const skillStatsCollaborative = formatStats(collaborativeHumanSkills);
  const engagementStatsIndividual = formatStats(individualEngagement);
  const engagementStatsCollaborative = formatStats(collaborativeEngagement);

  const postTestComparison = calculateIndependentTTest(individualPost, collaborativePost);
  const skillComparison = calculateIndependentTTest(individualHumanSkills, collaborativeHumanSkills);
  const engagementComparison = calculateIndependentTTest(individualEngagement, collaborativeEngagement);
  const pairedAchievement = calculatePairedTTest(
    pairedStudents.map(student => student.preTestScore as number),
    pairedStudents.map(student => student.postTestScore as number)
  );

  const submittedCount = submissions.filter(submission =>
    ['submitted', 'evaluated', 'revision_requested'].includes(submission.status)
  ).length;
  const humanEvaluatedCount = submissions.filter(submission =>
    submission.status === 'evaluated' && typeof submission.totalScore === 'number'
  ).length;
  const aiEvaluatedCount = submissions.filter(submission => typeof submission.aiTotalScore === 'number').length;

  const handleExportSPSS = () => {
    const csvData = generateSPSSCSV(students, submissions);
    const dateStr = new Date().toISOString().split('T')[0];
    downloadCSV(`EduCode_Observed_Research_Data_${dateStr}.csv`, csvData);
  };

  const comparisonLabel = (result: ReturnType<typeof calculateIndependentTTest>, n1: number, n2: number) => {
    if (n1 < 2 || n2 < 2) return 'بيانات غير كافية للاختبار';
    return result.isSignificant ? 'فرق دال إحصائيًا (p < 0.05)' : 'لم يظهر فرق دال إحصائيًا';
  };

  const comparisonRow = (
    label: string,
    result: ReturnType<typeof calculateIndependentTTest>,
    n1: number,
    n2: number
  ) => (
    <tr key={label} className="border-b border-[#39878A]">
      <td className="p-3 font-bold">{label}</td>
      <td className="p-3 text-center">{n1} / {n2}</td>
      <td className="p-3 text-center">{n1 >= 2 && n2 >= 2 ? result.tValue : '—'}</td>
      <td className="p-3 text-center">{n1 >= 2 && n2 >= 2 ? result.pValue : '—'}</td>
      <td className="p-3 text-center">{n1 >= 2 && n2 >= 2 ? result.effectSizeD : '—'}</td>
      <td className="p-3 text-center text-[#F3B49A]">{comparisonLabel(result, n1, n2)}</td>
    </tr>
  );

  const descriptiveRow = (label: string, groupLabel: string, stats: ReturnType<typeof calculateDescriptiveStats>) => (
    <tr key={`${label}-${groupLabel}`} className="border-b border-[#39878A]">
      <td className="p-3">{label}</td>
      <td className="p-3">{groupLabel}</td>
      <td className="p-3 text-center">{stats.n}</td>
      <td className="p-3 text-center">{stats.n ? stats.mean : '—'}</td>
      <td className="p-3 text-center">{stats.n ? stats.sd : '—'}</td>
      <td className="p-3 text-center">{stats.n ? stats.median : '—'}</td>
    </tr>
  );

  return (
    <div className="space-y-6" dir="rtl">
      <section className="bg-white p-5 rounded-2xl border border-[#83C5BE] text-[#006D77] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#006D77] text-white">بيانات فعلية فقط</span>
          <h2 className="text-xl font-extrabold text-[#004D54] mt-2">التحليل الإحصائي للأداء والتحصيل والانخراط</h2>
          <p className="text-xs text-[#52666A] mt-1">لا تُستبدل القيم المفقودة بمتوسطات افتراضية، ولا يُعد التسليم درجة أداء.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleExportSPSS} className="px-4 py-2.5 rounded-xl bg-[#006D77] hover:bg-[#004D54] text-white font-bold text-xs flex items-center gap-2">
            <Download className="w-4 h-4" /> تصدير CSV لـ SPSS / Excel
          </button>
          <button onClick={() => window.print()} className="px-4 py-2.5 rounded-xl border border-[#83C5BE] text-[#006D77] hover:bg-[#EDF6F9] font-bold text-xs flex items-center gap-2">
            <Printer className="w-4 h-4" /> طباعة التقرير
          </button>
        </div>
      </section>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#06383A] border border-[#39878A] p-4 text-white">
          <Users className="w-5 h-5 text-[#F3B49A]" />
          <p className="text-[11px] text-[#D7F1EF] mt-2">إجمالي الطلاب</p>
          <p className="text-2xl font-black">{students.length}</p>
        </div>
        <div className="rounded-2xl bg-[#06383A] border border-[#39878A] p-4 text-white">
          <BarChart3 className="w-5 h-5 text-[#F3B49A]" />
          <p className="text-[11px] text-[#D7F1EF] mt-2">مشروعات مسلّمة</p>
          <p className="text-2xl font-black">{submittedCount}</p>
          <p className="text-[10px] text-[#F3B49A]">مؤشر إنجاز فقط، وليس أداءً مهاريًا</p>
        </div>
        <div className="rounded-2xl bg-[#06383A] border border-[#39878A] p-4 text-white">
          <Award className="w-5 h-5 text-[#F3B49A]" />
          <p className="text-[11px] text-[#D7F1EF] mt-2">تقييمات بشرية معتمدة</p>
          <p className="text-2xl font-black">{humanEvaluatedCount}</p>
        </div>
        <div className="rounded-2xl bg-[#06383A] border border-[#39878A] p-4 text-white">
          <Brain className="w-5 h-5 text-[#F3B49A]" />
          <p className="text-[11px] text-[#D7F1EF] mt-2">تقييمات آلية أولية</p>
          <p className="text-2xl font-black">{aiEvaluatedCount}</p>
          <p className="text-[10px] text-[#F3B49A]">لا تدخل في المقارنة البحثية قبل الاعتماد</p>
        </div>
      </section>

      <section className="rounded-2xl border border-[#83C5BE] bg-[#EDF6F9] p-4 text-[#004D54] flex gap-3">
        <Info className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="text-xs leading-6">
          <strong>قاعدة احتساب الأداء المهاري:</strong> يُحسب متوسط أداء الطالب من درجات الروبرك البشرية المعتمدة فقط. تظهر درجات الذكاء الاصطناعي في التصدير كمتغير مستقل استكشافي، ولا تحل محل التحكيم البشري. المشروع التشاركي الواحد يُنسب إلى أعضاء الفريق عند حساب متوسط كل طالب.
        </div>
      </section>

      <section className="bg-[#06383A] p-5 rounded-2xl border border-[#39878A] text-white space-y-3">
        <h3 className="font-extrabold">الإحصاء الوصفي للمتغيرات الفعلية</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-[#042F32] text-[#F3B49A]">
              <tr>
                <th className="p-3">المتغير</th><th className="p-3">المجموعة</th><th className="p-3 text-center">N</th><th className="p-3 text-center">المتوسط</th><th className="p-3 text-center">SD</th><th className="p-3 text-center">الوسيط</th>
              </tr>
            </thead>
            <tbody>
              {descriptiveRow('الاختبار القبلي', 'فردي', preStatsIndividual)}
              {descriptiveRow('الاختبار القبلي', 'تشاركي', preStatsCollaborative)}
              {descriptiveRow('الاختبار البعدي', 'فردي', postStatsIndividual)}
              {descriptiveRow('الاختبار البعدي', 'تشاركي', postStatsCollaborative)}
              {descriptiveRow('الأداء المهاري — تحكيم بشري', 'فردي', skillStatsIndividual)}
              {descriptiveRow('الأداء المهاري — تحكيم بشري', 'تشاركي', skillStatsCollaborative)}
              {descriptiveRow('الانخراط — استجابات فعلية', 'فردي', engagementStatsIndividual)}
              {descriptiveRow('الانخراط — استجابات فعلية', 'تشاركي', engagementStatsCollaborative)}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-[#06383A] p-5 rounded-2xl border border-[#39878A] text-white space-y-3">
        <h3 className="font-extrabold">اختبارات الفروق بين المجموعتين</h3>
        <p className="text-[11px] text-[#D7F1EF]">لا يُعرض استنتاج دلالة إحصائية إلا عند توافر عينتين فعليتين لا يقل حجم كل منهما عن طالبين. قيم p تقديرية وفق دالة الاختبار الحالية وتحتاج مراجعة إحصائية نهائية قبل النشر.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-[#042F32] text-[#F3B49A]">
              <tr>
                <th className="p-3">المتغير</th><th className="p-3 text-center">N (فردي/تشاركي)</th><th className="p-3 text-center">t</th><th className="p-3 text-center">p</th><th className="p-3 text-center">Cohen's d</th><th className="p-3">النتيجة</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRow('الاختبار البعدي للتحصيل', postTestComparison, individualPost.length, collaborativePost.length)}
              {comparisonRow('الأداء المهاري — الدرجات البشرية المعتمدة', skillComparison, individualHumanSkills.length, collaborativeHumanSkills.length)}
              {comparisonRow('الانخراط الكلي', engagementComparison, individualEngagement.length, collaborativeEngagement.length)}
            </tbody>
          </table>
        </div>
        <div className="rounded-xl bg-[#0A4548] border border-[#39878A] p-3 text-xs text-[#D7F1EF]">
          الاختبار القبلي والبعدي المتزاوج: عدد الأزواج الفعلية = {pairedStudents.length}؛ قيمة t = {pairedStudents.length >= 2 ? pairedAchievement.tValue : '—'}؛ قيمة p = {pairedStudents.length >= 2 ? pairedAchievement.pValue : '—'}.
        </div>
      </section>

      <section className="bg-white border border-[#83C5BE] rounded-2xl p-4 text-xs text-[#52666A] leading-6">
        <strong className="text-[#004D54]">تنبيه بحثي:</strong> لا تُستخدم درجات التقييم الآلي بوصفها درجات أداء نهائية في اختبار الفروض قبل فحص عينة من التقييمات ومراجعتها بشريًا وتثبيت إجراء موحد للاعتماد. كما يجب عدم تفسير نقص البيانات على أنه درجة صفر.
        <span className="block mt-1">الطلاب الذين لم تُسجل لهم درجة فعلية يظهرون خارج حساب المتوسط، وتبقى خلاياهم فارغة في ملف CSV.</span>
      </section>
    </div>
  );
};
