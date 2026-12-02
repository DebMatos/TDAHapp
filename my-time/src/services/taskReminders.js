import { defaultPlanPreferences, defaultReminderPreferences } from './taskReminderPlan';

export const remindersSupported = false;
export const readReminderPreferences = async () => defaultReminderPreferences;
export const getReminderPermission = async () => 'blocked';
export const requestReminderPermission = getReminderPermission;
export const saveReminderPreferences = async () => {};
export const readPlanPreferences = async () => defaultPlanPreferences;
export const savePlanPreferences = async () => {};
export const subscribePlanRequests = () => () => {};
