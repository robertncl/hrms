export const COURSE_CATEGORIES = ['Onboarding', 'Compliance', 'Technical', 'Leadership', 'Soft skills'] as const;
export type CourseCategory = (typeof COURSE_CATEGORIES)[number];

export const COURSE_FORMATS = ['Self-paced', 'Video', 'Workshop'] as const;
export type CourseFormat = (typeof COURSE_FORMATS)[number];

export type Course = {
  id: number;
  title: string;
  category: CourseCategory;
  format: CourseFormat;
  durationHours: number;
  description: string;
  /** Mandatory courses are assigned to every new employee automatically. */
  mandatory: boolean;
  modules: string[];
  /** Derived by the API: how many people are enrolled, and how many have finished. Never says who. */
  enrolledCount?: number;
  completedCount?: number;
};

export type EnrollmentStatus = 'Not started' | 'In progress' | 'Completed';

export type Enrollment = {
  id: number;
  courseId: number;
  employeeId: number;
  assignedAt: string;
  dueDate?: string;
  completedModules: number;
  completedAt?: string;
  /** Derived by the API from completedModules. */
  status: EnrollmentStatus;
  /** Derived by the API: 0–100. */
  progress: number;
};
