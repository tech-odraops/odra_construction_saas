const express = require('express');
const router = express.Router();
const projectController = require("../controllers/projectController");
const {validateRoles} = require("../middleware/roles");
const {authen} = require("../middleware/tokenValidatorsMiddleware");

// create Project
/**
 * @openapi
 * /projects:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Create a project
 *     description: >
 *       Available to the Founder and Site Engineer.
 *       The project always belongs to the organization's Founder.
 *       When a Site Engineer creates a project, that Site Engineer
 *       is automatically assigned to it.
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - description
 *             properties:
 *               title:
 *                 type: string
 *                 example: Residential Building Project
 *               description:
 *                 type: string
 *                 example: Construction of a residential building.
 *               startDate:
 *                 type: string
 *                 format: date-time
 *               endDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       "201":
 *         description: Project created successfully.
 *       "400":
 *         description: Project title or description is missing.
 *       "401":
 *         description: Invalid authentication context.
 *       "403":
 *         description: User is not authorized or organization is inactive.
 *       "404":
 *         description: Organization Founder not found.
 *       "500":
 *         description: Could not create project.
 */
router.post(
    '/',
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    projectController.createProject
);

// get all project and search
/**
 * @openapi
 * /projects:
 *   get:
 *     tags:
 *       - Projects
 *     summary: List and search projects for the founder's organization
 *     description: Manager only. Supports filtering by search text, status, page, and limit.
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         required: false
 *         schema:
 *           type: string
 *           example: "bridge"
 *         description: Search by project title, description, or location.
 *       - in: query
 *         name: status
 *         required: false
 *         schema:
 *           type: string
 *           enum:
 *             - Ongoing
 *             - Completed
 *             - all
 *           default: all
 *         description: Optional project status filter.
 *       - in: query
 *         name: page
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *         description: Page number for pagination.
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 20
 *           default: 10
 *         description: Number of projects per page.
 *     responses:
 *       "200":
 *         description: Project list or filtered search results.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 projects:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/Project"
 *                 message:
 *                   type: string
 *                 total:
 *                   type: integer
 *                   example: 12
 *                 page:
 *                   type: integer
 *                   example: 1
 *                 limit:
 *                   type: integer
 *                   example: 10
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get('/',authen,validateRoles("Founder"),projectController.getProject);

// get all project for the siteEn
/**
 * @openapi
 * /projects/my-projects:
 *   get:
 *     tags:
 *       - Projects
 *     summary: List projects assigned to the site engineer
 *     description: Site engineer only. Supports filtering assigned projects by title, description, or location with a search query (up to 100 characters).
 *     parameters:
 *       - in: query
 *         name: search
 *         required: false
 *         schema:
 *           type: string
 *           maxLength: 100
 *           example: "bridge"
 *         description: Case-insensitive project title, description, or location search.
 *     responses:
 *       "200":
 *         description: Assigned projects, or an empty list.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 projects:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/Project"
 *                 message:
 *                   type: string
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get('/my-projects',authen,validateRoles("Site Engineer"),projectController.getProjectSE);

// get dashboard summary for contractor
/**
 * @openapi
 * /projects/dashboard:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get organization project dashboard totals
 *     description: Manager only.
 *     responses:
 *       "200":
 *         description: Project counts and up to five recent projects.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 totalProjects:
 *                   type: integer
 *                 ongoingProjects:
 *                   type: integer
 *                 completedProjects:
 *                   type: integer
 *                 recentProjects:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       title:
 *                         type: string
 *                       status:
 *                         type: string
 *                         enum:
 *                           - Ongoing
 *                           - Completed
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/dashboard",authen, validateRoles("Founder"),projectController.getContractorDashboard);

// single project for contractor or Site Engineer
/**
 * @openapi
 * /projects/{id}:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get project details and reports
 *     description: Manager or site engineer.
 *     responses:
 *       "200":
 *         description: Project document populated with contractor, site engineer, and reports.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 project:
 *                   $ref: "#/components/schemas/Project"
 *       "404":
 *         description: Project not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get('/:id',authen,validateRoles(["Founder","Site Engineer"]),projectController.getProjectById);

// complete project
/**
 * @openapi
 * /projects/{projectId}/complete:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Mark a project as completed
 *     description: >
 *       Available to the Founder who owns the project and Site Engineers
 *       assigned to the project. Request body is not required.
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: Project completed successfully.
 *       "400":
 *         description: Invalid project ID or project already completed.
 *       "403":
 *         description: User is not authorized to complete this project.
 *       "404":
 *         description: Project not found.
 *       "500":
 *         description: Internal server error.
 */
router.post(
    "/:projectId/complete",
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    projectController.completeProject
);


// get wage
/**
 * @openapi
 * /projects/{projectId}/wages:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Calculate project worker wages
 *     description: Manager only.
 *     responses:
 *       "200":
 *         description: Worker wages and project total.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     workers:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           workerId:
 *                             type: string
 *                           name:
 *                             type: string
 *                           payoutType:
 *                             type: string
 *                             enum:
 *                               - daily
 *                               - monthly
 *                           totalWage:
 *                             type: number
 *                     totalProjectWage:
 *                       type: number
 *       "404":
 *         description: Project not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get( "/:projectId/wages", authen,validateRoles(["Founder"]), projectController.getProjectWages);

// delete project 
/**
 * @openapi
 * /projects/{id}:
 *   delete:
 *     tags:
 *       - Projects
 *     summary: Delete a project and its related records
 *     description: >
 *       Available to the Founder who owns the project and Site Engineers
 *       assigned to the project.
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: Project and related records deleted successfully.
 *       "400":
 *         description: Invalid project ID.
 *       "403":
 *         description: User is not authorized to delete this project.
 *       "404":
 *         description: Project not found.
 *       "500":
 *         description: Internal server error.
 */
router.delete(
    "/:id",
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    projectController.deleteProject
);


// add miscellaneous item
/**
 * @openapi
 * /projects/{projectId}/miscellaneous:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Add a miscellaneous project expense
 *     description: Site engineer only. totalCost and initial status are calculated/set
 *       by the backend.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - itemName
 *               - purchaseDate
 *               - unit
 *               - quantity
 *               - pricePerUnit
 *             properties:
 *               itemName:
 *                 type: string
 *               purchaseDate:
 *                 type: string
 *                 format: date
 *               unit:
 *                 type: string
 *               quantity:
 *                 type: number
 *               pricePerUnit:
 *                 type: number
 *     responses:
 *       "201":
 *         description: Expense added; data contains the project's miscellaneousItems array.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/MiscellaneousItem"
 *       "404":
 *         description: Project not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.post(
    "/:projectId/miscellaneous",
    authen,
    validateRoles("Site Engineer"),
    projectController.addMiscellaneousItem
);

// approve/reject miscellaneous item
/**
 * @openapi
 * /projects/{projectId}/miscellaneous/{itemId}/status:
 *   patch:
 *     tags:
 *       - Projects
 *     summary: Approve or reject a miscellaneous expense
 *     description: Manager only.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *                 enum:
 *                   - Approved
 *                   - Rejected
 *               rejectionReason:
 *                 type: string
 *     responses:
 *       "200":
 *         description: Expense status updated.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                 data:
 *                   $ref: "#/components/schemas/MiscellaneousItem"
 *       "404":
 *         description: Project or item not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.patch(
    "/:projectId/miscellaneous/:itemId/status",
    authen,
    validateRoles("Founder"),
    projectController.updateMiscellaneousStatus
);

// patch request to update title
/**
 * @openapi
 * /projects/{projectId}/title:
 *   patch:
 *     tags:
 *       - Projects
 *     summary: Update project title
 *     description: >
 *       Available to the Founder who owns the project and Site Engineers
 *       assigned to the project.
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *                 example: Updated Residential Project
 *     responses:
 *       "200":
 *         description: Project title updated successfully.
 *       "400":
 *         description: Invalid project ID or title.
 *       "403":
 *         description: User is not authorized to update this project.
 *       "404":
 *         description: Project not found.
 *       "500":
 *         description: Internal server error.
 */
router.patch(
    "/:projectId/title",
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    projectController.updateProjectTitle
);


// site eng dashboard
/**
 * @openapi
 * /projects/site-engineer/dashboard:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get Site Engineer dashboard
 *     description: >
 *       Returns project counts and the five most recent projects
 *       assigned to the authenticated Site Engineer.
 *     security:
 *       - cookieAuth: []
 *     responses:
 *       "200":
 *         description: Site Engineer dashboard data.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 totalProjects:
 *                   type: integer
 *                   example: 4
 *                 ongoingProjects:
 *                   type: integer
 *                   example: 3
 *                 completedProjects:
 *                   type: integer
 *                   example: 1
 *                 recentProjects:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       title:
 *                         type: string
 *                       status:
 *                         type: string
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *       "401":
 *         description: Invalid authentication context.
 *       "403":
 *         description: User is not authorized.
 *       "500":
 *         description: Internal server error.
 */
router.get(
    "/site-engineer/dashboard",
    authen,
    validateRoles("Site Engineer"),
    projectController.getSiteEngineerDashboard
);

module.exports = router;
