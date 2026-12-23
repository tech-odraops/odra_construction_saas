import axiosInstance from "../utils/axiosInstance";

const projectPath = (projectId) => `/labour/projects/${encodeURIComponent(projectId)}`;

// { date, labourOnSite, counts, labour: [{ ...labour, attendanceStatus }] }
export const fetchDailyAttendance = async (projectId, date) => {
  const { data } = await axiosInstance.get(`${projectPath(projectId)}/attendance`, { params: { date } });
  return data;
};

// Changes only the labour in `records` ([{ labourId, status }]).
export const markAttendance = async (projectId, date, records) => {
  const { data } = await axiosInstance.put(`${projectPath(projectId)}/attendance`, { date, records });
  return data;
};

// { labourOnSite, labour: [{ ...labour, totalDue, totalPaid, advanceLeft, lastPaidAmount, lastPaidDate }] }
export const fetchPayables = async (projectId) => {
  const { data } = await axiosInstance.get(`${projectPath(projectId)}/payables`);
  return data;
};

export const createLabour = async (projectId, labour) => {
  const { data } = await axiosInstance.post(projectPath(projectId), labour);
  return data.labour;
};

// { labour, summary: { totalDue, totalPaid, advanceLeft, ... } }
export const fetchLabour = async (labourId) => {
  const { data } = await axiosInstance.get(`/labour/${encodeURIComponent(labourId)}`);
  return data;
};

// One labourer's marked days, newest first. The range can be at most 366 days.
export const fetchLabourAttendance = async (labourId, { from, to }) => {
  const { data } = await axiosInstance.get(`/labour/${encodeURIComponent(labourId)}/attendance`, { params: { from, to } });
  return data.records || [];
};

export const fetchLabourPayments = async (labourId, type) => {
  const { data } = await axiosInstance.get(`/labour/${encodeURIComponent(labourId)}/payments`, { params: { type } });
  return data.payments || [];
};

// Partial labour and wage update; wage changes take effect from today.
export const updateLabour = async (labourId, updates) => {
  const { data } = await axiosInstance.patch(`/labour/${encodeURIComponent(labourId)}`, updates);
  return data;
};

// `status` is "active" or "inactive"; today still counts when marked inactive.
export const updateLabourStatus = async (labourId, status) => {
  const { data } = await axiosInstance.patch(`/labour/${encodeURIComponent(labourId)}/status`, { status });
  return data.labour;
};

export const addLabourPayment = async (labourId, payment) => {
  const { data } = await axiosInstance.post(`/labour/${encodeURIComponent(labourId)}/payments`, payment);
  return data;
};
