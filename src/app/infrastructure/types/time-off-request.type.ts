export const TIME_OFF_TYPES = ['Vacation', 'Sick Leave', 'Maternity Leave', 'Paternity Leave', 'Other'] as const;
export type LeaveType = (typeof TIME_OFF_TYPES)[number];
export const TIME_OFF_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;

/** The longest comment a request may carry. */
export const MAX_COMMENT_LENGTH = 500;

export type TimeOffRequest = {
    id: number;
    employeeId: number;
    startDate: string;
    endDate: string;
    /** Why they are away. Only the person and whoever approves their leave are sent it. */
    type?: LeaveType;
    status: (typeof TIME_OFF_STATUSES)[number];
    comment?: string;
};
