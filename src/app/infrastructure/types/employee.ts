export type Employee = {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    position: 'Developer' | 'Designer' | 'QA' | 'Manager';
    level: 'Junior' | 'Middle' | 'Senior' | 'Lead';
    isAvailable: boolean;
    profilePicture: string;
    department?: Department;
    jobTitle?: string;
    /** ISO date they joined. */
    startDate?: string;
    location?: string;
    /** Who they report to; null when cleared. */
    managerId?: number | null;
    /** Worked out by the API: people with a contract are contract staff, everyone else is permanent. */
    employmentType?: 'Permanent' | 'Contract';
    /** Contract staff: the last day agreed so far, for those who may see it. */
    contractEndsAt?: string;
    /** Private: only HR and the person themselves see these. */
    phone?: string;
    personalEmail?: string;
};

/** Fields only HR (EditEmployeePrivateDetails) may change. */
export const PRIVATE_EMPLOYEE_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'personalEmail'] as const;

/**
 * The private details that are also kept out of sight: only HR and the person
 * themselves get them from the API. Name and work email stay in the directory.
 */
export const CONFIDENTIAL_EMPLOYEE_FIELDS = ['phone', 'personalEmail'] as const;

export const DEPARTMENTS = ['Engineering', 'Design', 'Quality', 'Delivery'] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const LOCATIONS = ['London', 'Lisbon', 'Berlin', 'Remote'] as const;
