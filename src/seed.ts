import { pathToFileURL } from "node:url";
import { getDatabase, connectDatabase, closeDatabase } from "./db.js";

const tutors = [
  { name: "Nusrat Jahan", email: "nusrat.math@example.com", role: "tutor" },
  { name: "Ahsan Rahman", email: "ahsan.physics@example.com", role: "tutor" },
  { name: "Samira Haque", email: "samira.ielts@example.com", role: "tutor" },
  { name: "Farhan Kabir", email: "farhan.code@example.com", role: "tutor" },
  { name: "Tanjim Sultana", email: "tanjim.chem@example.com", role: "tutor" },
  { name: "Rafi Ahmed", email: "rafi.english@example.com", role: "tutor" },
  { name: "Mehjabin Chowdhury", email: "meh.bio@example.com", role: "tutor" },
  { name: "Mahmud Hasan", email: "mahmud.acct@example.com", role: "tutor" },
  { name: "Shaila Akter", email: "shaila.primary@example.com", role: "tutor" },
  { name: "Sabbir Hossain", email: "sabbir.econ@example.com", role: "tutor" },
  { name: "Maliha Noor", email: "maliha.bangla@example.com", role: "tutor" },
  { name: "Imran Sayeed", email: "imran.sat@example.com", role: "tutor" },
];

const students = [
  { name: "Ariana Rahman", email: "ariana.student@example.com", role: "student" },
  { name: "Nabil Hasan", email: "nabil.student@example.com", role: "student" },
  { name: "Sara Ahmed", email: "sara.student@example.com", role: "student" },
];

const listings = [
  ["Build confidence in Higher Math", "Mathematics", "Class 9-10", "Offline", "Dhanmondi, Dhaka", 6000, 3, "nusrat.math@example.com", "A calm, structured approach to algebra, geometry, and problem-solving, with short weekly progress check-ins.", "https://images.unsplash.com/photo-1503676260728-1c00da094a0b?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Physics, made visual", "Physics", "HSC", "Online", "Online", 7500, 3, "ahsan.physics@example.com", "Understand the ideas behind each equation with guided practice for mechanics, waves, and electricity.", "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["IELTS speaking, one conversation at a time", "IELTS", "Adult learner", "Online", "Online", 5000, 2, "samira.ielts@example.com", "Friendly live speaking practice with clear feedback on fluency, vocabulary, and confidence.", "https://images.unsplash.com/photo-1427504494785-3a9ca7044f45?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Programming fundamentals for beginners", "Programming", "University", "Online", "Online", 8000, 2, "farhan.code@example.com", "Learn to think in code through small projects, practical exercises, and supportive review sessions.", "https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Chemistry revision studio", "Chemistry", "HSC", "Offline", "Uttara, Dhaka", 6500, 3, "tanjim.chem@example.com", "Make organic and physical chemistry easier with topic maps, demonstrations, and exam-style practice.", "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["English literature & writing lab", "English", "Class 7-8", "Offline", "Mirpur, Dhaka", 4500, 2, "rafi.english@example.com", "Build strong reading habits, thoughtful writing, and the confidence to share ideas in class.", "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Biology through diagrams and stories", "Biology", "HSC", "Online", "Online", 7000, 3, "meh.bio@example.com", "Connect concepts across human physiology, genetics, and ecology with visual notes and quizzes.", "https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Accounting made practical", "Accounting", "Class 11-12", "Offline", "Banani, Dhaka", 5500, 2, "mahmud.acct@example.com", "Practice financial statements and core accounting principles with real-world examples.", "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Primary school learning companion", "General Studies", "Class 4-5", "Offline", "Mohammadpur, Dhaka", 4000, 4, "shaila.primary@example.com", "Patient, all-subject support that helps young learners develop strong study routines.", "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Economics for curious minds", "Economics", "University", "Online", "Online", 8500, 2, "sabbir.econ@example.com", "Explore microeconomics and macroeconomics through current examples and guided problem sets.", "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["Confident Bangla reading club", "Bangla", "Class 6-8", "Online", "Online", 3500, 2, "maliha.bangla@example.com", "Build vocabulary and expressive reading with short stories, poems, and creative prompts.", "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=1200&h=600&q=80"],
  ["SAT math problem-solving group", "Mathematics", "Adult learner", "Online", "Online", 9000, 2, "imran.sat@example.com", "A focused small-group course on test strategy, timing, and core SAT mathematics concepts.", "https://images.unsplash.com/photo-1481627834876-b7833e8f5570?auto=format&fit=crop&w=1200&h=600&q=80"],
] as const;

export async function seed() {
  await connectDatabase();
  const database = getDatabase();
  const now = new Date();
  for (const user of [...tutors, ...students]) {
    await database.collection("users").updateOne(
      { email: user.email },
      {
        $setOnInsert: {
          ...user,
          plan: "free",
          image: "",
          phone: "",
          bio: "Happy to be part of the MentorLagbe community.",
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
          fixture: true,
        },
      },
      { upsert: true },
    );
  }

  const tuitionIds: string[] = [];
  for (const [index, [title, subject, classLevel, mode, location, monthlyFee, daysPerWeek, tutorEmail, description, bannerImage]] of listings.entries()) {
    const tutor = tutors.find((candidate) => candidate.email === tutorEmail);
    if (!tutor) throw new Error(`Missing sample tutor for ${title}.`);
    await database.collection("tuitions").updateOne(
      { fixtureKey: `seed-${index + 1}` },
      {
        $set: {
          title,
          subject,
          classLevel,
          mode,
          location,
          monthlyFee,
          daysPerWeek,
          bannerImage,
          description,
          tutorName: tutor.name,
          tutorEmail,
          approvalStatus: "approved",
          isActive: true,
          createdAt: new Date(now.getTime() - index * 86_400_000),
          fixture: true,
        },
      },
      { upsert: true },
    );
    const tuition = await database.collection("tuitions").findOne({ fixtureKey: `seed-${index + 1}` });
    if (!tuition) throw new Error(`Could not load sample tuition ${title}.`);
    tuitionIds.push(tuition._id.toString());
  }

  const sampleApplications = [
    { tuitionIndex: 0, student: students[0], status: "accepted", phone: "+8801700000001", schedule: "Sun, Tue, Thu after 5pm" },
    { tuitionIndex: 1, student: students[1], status: "pending", phone: "+8801700000002", schedule: "Evenings, three days a week" },
    { tuitionIndex: 3, student: students[2], status: "pending", phone: "+8801700000003", schedule: "Saturday and Monday after 6pm" },
  ];
  for (const [index, application] of sampleApplications.entries()) {
    const tuition = await database.collection("tuitions").findOne({ fixtureKey: `seed-${application.tuitionIndex + 1}` });
    if (!tuition) throw new Error("Sample tuition disappeared while seeding applications.");
    await database.collection("applications").updateOne(
      { tuitionId: tuition._id.toString(), studentEmail: application.student.email },
      {
        $set: {
          tuitionId: tuition._id.toString(),
          tuitionTitle: tuition.title,
          subject: tuition.subject,
          monthlyFee: tuition.monthlyFee,
          tutorEmail: tuition.tutorEmail,
          tutorName: tuition.tutorName,
          studentName: application.student.name,
          studentEmail: application.student.email,
          studentPhone: application.phone,
          preferredSchedule: application.schedule,
          studentNote: "Hoping to start classes soon.",
          status: application.status,
          appliedAt: new Date(now.getTime() - index * 86_400_000),
          fixture: true,
        },
      },
      { upsert: true },
    );
  }
  console.log(`Seeded ${tutors.length} tutors, ${students.length} students, ${tuitionIds.length} tuitions, and ${sampleApplications.length} sample applications.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed()
    .catch((error: unknown) => {
      console.error("Could not seed sample data:", error);
      process.exitCode = 1;
    })
    .finally(async () => closeDatabase());
}
