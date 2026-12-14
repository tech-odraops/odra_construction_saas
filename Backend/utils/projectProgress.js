// Task progress rules shared by the project dashboard and project lists.

// Completed tasks are 100%; others use reported quantity against the task total.
const taskProgressPercent = (task) => {
    if (task.status === "Completed") return 100;
    if (!(task.totalQuantity > 0)) return 0;
    return Math.min(100, Math.round(((task.progressQuantity || 0) / task.totalQuantity) * 100));
};

// Average task progress for one project, with completed and total task counts.
const summarizeProjectProgress = (tasks) => {
    const totalTasks = tasks.length;
    if (!totalTasks) return { completionPercent: 0, completedTasks: 0, totalTasks: 0 };
    const percentTotal = tasks.reduce((sum, task) => sum + taskProgressPercent(task), 0);
    return {
        completionPercent: Math.round(percentTotal / totalTasks),
        completedTasks: tasks.filter((task) => task.status === "Completed").length,
        totalTasks
    };
};

module.exports = { taskProgressPercent, summarizeProjectProgress };
