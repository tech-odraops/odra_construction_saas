import React, { Suspense } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Box, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import AddCircleRoundedIcon from "@mui/icons-material/AddCircleRounded";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import PermMediaOutlinedIcon from "@mui/icons-material/PermMediaOutlined";
import Button from "./atoms/Button/Button";
import AppNavbar from "./AppNavbar";
import PageLoader from "./PageLoader";
import BottomActionBarSlot from "./molecules/BottomActionBar/BottomActionBarSlot";
import AppBottomNav from "./molecules/AppBottomNav/AppBottomNav";
import SidebarProjects from "./molecules/SidebarProjects/SidebarProjects";
import NavbarActionsSlotContext from "./molecules/NavbarActionsSlot/NavbarActionsSlotContext";
import BottomActionBarSlotContext from "./molecules/BottomActionBar/BottomActionBarSlotContext";
import { logoutUser } from "../services/authService";
import Tooltip from "./atoms/Tooltip/Tooltip";

const contractorMenuItems = [
  { label: "Home", path: "/founder/home", Icon: HomeOutlinedIcon },
  { label: "Projects", path: "/founder/project", Icon: FolderOpenOutlinedIcon, showProjects: true },
  { label: "Add New Project", path: "/founder/add-project", Icon: AddCircleRoundedIcon, hideInBottomNav: true },
  { label: "Assets", path: "/founder/assets", Icon: PermMediaOutlinedIcon },
  { label: "Team", path: "/founder/workers", Icon: GroupsOutlinedIcon, comingSoon: true },
];

export default function AppLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [bottomBarSlot, setBottomBarSlot] = React.useState(null);
  const [navbarActionsSlot, setNavbarActionsSlot] = React.useState(null);
  const isSiteEngineer = pathname.startsWith("/site-engineer");
  const isProjectDetails = pathname.startsWith("/founder/project/");
  const isGalleryPage = pathname.endsWith("/assets");
  const menuItems = isSiteEngineer
    ? [
      { label: "Home", path: "/site-engineer/home", Icon: HomeOutlinedIcon },
      { label: "Projects", path: "/site-engineer/projects", Icon: FolderOpenOutlinedIcon, showProjects: true },
      { label: "Assets", path: "/site-engineer/assets", Icon: PermMediaOutlinedIcon },
    ]
    : contractorMenuItems;

  const logout = async () => {
    // Clears the HTTP-only cookie on the backend, then the local session
    // (the local session is cleared even if the request fails).
    await logoutUser();
    navigate("/home");
  };

  const sidebar = (
    <>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, height: "var(--dashboard-header-height)", minHeight: 0, boxSizing: "border-box", p: 1.5, borderBottom: "1px solid var(--color-dashboard-border)" }}>
        <Box sx={{ width: 36, height: 36, display: "grid", placeItems: "center", borderRadius: 1, bgcolor: "var(--color-organization-profile-avatar-surface)", color: "var(--palette-primary-main)", fontWeight: 700, fontSize: 20 }}>
          {isSiteEngineer ? "S" : "B"}
        </Box>
        <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{isSiteEngineer ? "Site Engineer" : "Founder"}</Typography>
      </Box>
      <Box component="nav" sx={{ flex: 1, minHeight: 0, overflowY: "auto", p: 1.5 }}>
        {menuItems.map((item) => {
          const { label, path, Icon, comingSoon, showProjects } = item;
          if (showProjects) return <SidebarProjects key={path} item={item} isSiteEngineer={isSiteEngineer} />;
          const active = pathname === path || pathname.startsWith(`${path}/`);
          if (comingSoon) {
            return (
              <Tooltip key={path} title="Coming soon" placement="right">
                <Box
                  role="link"
                  tabIndex={0}
                  aria-disabled="true"
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1.25,
                    px: 1.5,
                    py: 1.25,
                    mb: 0.75,
                    borderRadius: 1.5,
                    color: "var(--color-organization-profile-nav-item-text)",
                    borderLeft: "3px solid transparent",
                    fontWeight: 500,
                    opacity: "var(--effect-disabled-opacity)",
                    cursor: "not-allowed",
                  }}
                >
                  <Box component={Icon} sx={{ fontSize: 20 }} />
                  <Typography sx={{ fontSize: 14, fontWeight: "inherit" }}>{label}</Typography>
                </Box>
              </Tooltip>
            );
          }
          return (
            <Box
              key={path}
              component={Link}
              to={path}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1.25,
                px: 1.5,
                py: 1.25,
                mb: 0.75,
                borderRadius: 1.5,
                textDecoration: "none",
                color: active ? "var(--color-dashboard-nav-active-border)" : "var(--color-organization-profile-nav-item-text)",
                bgcolor: active ? "var(--color-dashboard-nav-active)" : "transparent",
                borderLeft: active ? "3px solid var(--color-dashboard-nav-active-border)" : "3px solid transparent",
                fontWeight: active ? 700 : 500,
                "&:hover": { bgcolor: "var(--color-dashboard-nav-active)" },
              }}
            >
              <Box component={Icon} sx={{ fontSize: 20 }} />
              <Typography sx={{ fontSize: 14, fontWeight: "inherit" }}>{label}</Typography>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ flexShrink: 0, display: "flex", alignItems: "center", height: "var(--bottom-bar-height)", boxSizing: "border-box", px: 1.5, borderTop: "var(--dashboard-border-width) solid var(--color-dashboard-border)" }}>
        <Button
          variant="contained"
          fullWidth
          onClick={logout}
          sx={{
            justifyContent: "flex-start",
            fontWeight: "var(--font-weight-semibold)",
          }}
        >
          {t("navbar.logout")}
        </Button>
      </Box>
    </>
  );

  return (
    <Box sx={{ height: "100dvh", minHeight: 0, overflow: "hidden", bgcolor: "var(--color-dashboard-canvas)", color: "var(--color-organization-profile-text)" }}>
      <Box sx={{ display: "flex", alignItems: "stretch", height: "100%", minHeight: 0 }}>

        <Box
          component="aside"
          sx={{
            display: { xs: "none", md: "flex" },
            flexDirection: "column",
            width: "var(--dashboard-sidebar-width)",
            flexShrink: 0,
            height: "100%",
            minHeight: 0,
            bgcolor: "var(--color-dashboard-sidebar-surface)",
            border: "1px solid var(--color-dashboard-border)",
            borderRight: 0,
            overflow: "hidden",
          }}
        >
          {sidebar}
        </Box>

        <NavbarActionsSlotContext.Provider value={navbarActionsSlot}>
        <BottomActionBarSlotContext.Provider value={bottomBarSlot}>
          <Box sx={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0, height: "100%", overflow: "hidden" }}>
            <AppNavbar
              dashboard
              siteEngineer={isSiteEngineer}
              sticky={isProjectDetails}
              onLogout={logout}
              actionsSlotRef={setNavbarActionsSlot}
              drawerItems={menuItems}
            />
            <Box component="main" className="dashboard-content-scroll" sx={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", borderLeft: "1px solid var(--color-dashboard-border)", boxSizing: "border-box", p: isGalleryPage ? "22px" : 0 }}>
              <Suspense fallback={<PageLoader />}>
                <Outlet />
              </Suspense>
            </Box>
            <BottomActionBarSlot slotRef={setBottomBarSlot} />
            <AppBottomNav items={menuItems.filter((item) => !item.comingSoon && !item.hideInBottomNav)} />
          </Box>
        </BottomActionBarSlotContext.Provider>
        </NavbarActionsSlotContext.Provider>

      </Box>
    </Box>
  );
}
