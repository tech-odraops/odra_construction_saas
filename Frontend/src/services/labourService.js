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

// Partial labour and wage update; wage changes take effect from today.
export const updateLabour = async (labourId, updates) => {
  const { data } = await axiosInstance.patch(`/labour/${encodeURIComponent(labourId)}`, updates);
  return data;
};

export const addLabourPayment = async (labourId, payment) => {
  const { data } = await axiosInstance.post(`/labour/${encodeURIComponent(labourId)}/payments`, payment);
  return data;
};
