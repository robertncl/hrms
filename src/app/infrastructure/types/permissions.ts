export type Permissions =
  | 'ViewEmployees'
  | 'EditEmployeeGeneralDetails'
  | 'EditEmployeePrivateDetails'
  | 'DeleteEmployee'
  | 'CreateEmployee'
  | 'ManageCourses'
  | 'ApproveTimeOff'
  | 'ManageHiring'
  | 'AssignTraining'
  /**
   * Reach beyond your own reporting line. Without it, approving time off,
   * editing people and assigning training cover only the people who report
   * to you, directly or through their managers.
   */
  | 'OrgWideAccess'
  /**
   * See other people's pay and equity, and propose salary changes for HR to
   * decide. Within your reporting line unless you also have OrgWideAccess.
   * Everyone always sees their own.
   */
  | 'ViewCompensation'
  /** Record and approve salary changes, grant equity, and set pay bands and the share price. */
  | 'ManageCompensation'
  /**
   * Write the manager's side of reviews, and see and set goals, for the people
   * in your reporting line (everyone with OrgWideAccess).
   */
  | 'ReviewPerformance'
  /** Start and close review cycles, and see every review and goal. */
  | 'ManagePerformance'
  /**
   * Start and run onboarding and offboarding for anyone, and tick HR's tasks.
   * Managers and the person tick their own tasks without it.
   */
  | 'ManageJourneys'
  /** Read the audit log: every change, refusal and sign-in, by whom and when. */
  | 'ViewAuditLog'
  /**
   * File and remove anyone's documents (contracts, payslips) and publish
   * company policies. Everyone files their own identity documents and
   * certificates without it.
   */
  | 'ManageDocuments'
  /** Write, open and close surveys, and read their full results (still only in groups of three or more). */
  | 'ManageSurveys'
  /**
   * Run benefits enrollment: open windows, grant a life-event window, and
   * see and record anyone's choices and dependants.
   */
  | 'ManageBenefits';

export const ALL_PERMISSION_NAMES: Permissions[] = [
  'ViewEmployees',
  'EditEmployeeGeneralDetails',
  'EditEmployeePrivateDetails',
  'DeleteEmployee',
  'CreateEmployee',
  'ManageCourses',
  'ApproveTimeOff',
  'ManageHiring',
  'AssignTraining',
  'OrgWideAccess',
  'ViewCompensation',
  'ManageCompensation',
  'ReviewPerformance',
  'ManagePerformance',
  'ManageJourneys',
  'ViewAuditLog',
  'ManageDocuments',
  'ManageSurveys',
  'ManageBenefits',
];
