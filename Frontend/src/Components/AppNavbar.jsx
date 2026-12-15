import React from "react";
import { Link, useNavigate } from "react-router-dom";
import Divider from "@mui/material/Divider";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";
import SocialBar from "./SocialBar";

import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  Drawer,
  List,
  ListItem,
  ListItemText,
  Avatar,
  Select,
  MenuItem,
  Menu,
  useMediaQuery
} from "@mui/material";
import Button from "./atoms/Button/Button";

import MenuIcon from "@mui/icons-material/Menu";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import NotificationsNoneOutlinedIcon from "@mui/icons-material/NotificationsNoneOutlined";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import axiosInstance from "../utils/axiosInstance";
import { getCachedOrFetchSiteEngineerProfile } from "../utils/siteEngineerProfileApi";
import { useSelector } from "react-redux";
import { selectOrganizationName, selectUserName } from "../redux/slices/authSlice";
import Tooltip from "./atoms/Tooltip/Tooltip";

function getOwnerInitials(organizationName, userName) {
  const ownerName = (organizationName || userName)?.trim();
  if (!ownerName) return "P";
  return ownerName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

function NavbarAvatar({ avatarUrl, initials, isProfileLoading, ...props }) {
  const [loadedUrl, setLoadedUrl] = React.useState(null);
  const isLoading = isProfileLoading || (Boolean(avatarUrl) && loadedUrl !== avatarUrl);

  return (
    <Avatar
      {...props}
      className={`contractor-profile-avatar${isLoading ? " contractor-profile-avatar--loading" : ""}`}
      src={avatarUrl || undefined}
      alt=""
      slotProps={{
        img: {
          onLoad: () => setLoadedUrl(avatarUrl),
          onError: () => setLoadedUrl(avatarUrl),
        },
      }}
    >
      {initials}
    </Avatar>
  );
}

export default function AppNavbar({
  dashboard = false,
  siteEngineer = false,
  sticky = false,
  showMobileNavigation = true,
  showMobileDrawer = showMobileNavigation,
  onMobileMenuClick,
  onLogout,
  actionsSlotRef,
  drawerItems,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [openDrawer, setOpenDrawer] = React.useState(false);
  const [avatarUrl, setAvatarUrl] = React.useState(null);
  const [avatarRequestLoading, setAvatarRequestLoading] = React.useState(true);
  const userName = useSelector(selectUserName);
  const organizationName = useSelector(selectOrganizationName);
  const [avatarName, setAvatarName] = React.useState(() => userName || "");
  // On phones the sidebar (and its Logout) is hidden, so the avatar opens Profile / Log out.
  const isCompact = useMediaQuery((theme) => theme.breakpoints.down("md"));
  const useAccountMenu = isCompact && Boolean(onLogout);
  const [accountMenuAnchor, setAccountMenuAnchor] = React.useState(null);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const closeAccountMenu = () => setAccountMenuAnchor(null);
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
      closeAccountMenu();
    }
  };

  React.useEffect(() => {
    const handleProfileUpdate = (event) => {
      if (event.detail?.name) setAvatarName(event.detail.name);
      setAvatarUrl(event.detail?.avatarUrl || null);
    };
    window.addEventListener("profile:updated", handleProfileUpdate);
    return () => window.removeEventListener("profile:updated", handleProfileUpdate);
  }, []);

  React.useEffect(() => {
    let active = true;
    setAvatarRequestLoading(true);
    setAvatarUrl(null);
    if (!siteEngineer) localStorage.removeItem("organizationLogo");
    const profileRequest = siteEngineer
      ? getCachedOrFetchSiteEngineerProfile().then((profile) => ({ data: { profile } }))
      : axiosInstance.get("/profile/organization");
    profileRequest.then(({ data }) => {
      if (!active) return;
      const person = siteEngineer ? data.profile : data.organization;
      const url = siteEngineer
        ? person?.profilePictureThumbnailUrl
        : person?.logoThumbnailUrl;
      setAvatarUrl(url || null);
      if (person?.name) setAvatarName(person.name);
    }).catch(() => {}).finally(() => {
      if (active) setAvatarRequestLoading(false);
    });
    return () => { active = false; };
  }, [siteEngineer]);

  const avatarInitials = avatarName.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || (siteEngineer ? "S" : getOwnerInitials(organizationName, userName));

  const menuItems = siteEngineer
    ? [{ label: t("navbar.all_projects"), path: "/site-engineer/projects", icon: FolderOpenOutlinedIcon }]
    : [
      { label: t("navbar.add_project"), path: "/founder/add-project", icon: AddCircleOutlineIcon },
      { label: t("navbar.all_projects"), path: "/founder/project", icon: FolderOpenOutlinedIcon },
      { label: t("navbar.workers"), path: "/founder/workers", icon: GroupsOutlinedIcon },
    ];
  // With drawerItems (the app layout's sidebar items) the menu button is tablet-only; phones use the bottom nav.
  const mobileDrawerItems = drawerItems ? drawerItems.filter((item) => !item.comingSoon) : menuItems;
  const menuButtonDisplay = drawerItems ? { xs: "none", sm: "inline-flex", md: "none" } : { xs: "inline-flex", md: "none" };
  const homePath = siteEngineer ? "/site-engineer/home" : "/founder/home";
  const profilePath = siteEngineer ? "/site-engineer/profile" : "/founder/organization-profile";
  const accountMenuOpen = Boolean(accountMenuAnchor);
  const avatarSx = {
    bgcolor: "var(--color-organization-profile-avatar-surface)",
    color: "var(--palette-primary-main)",
    width: 40,
    height: 40,
    fontSize: "var(--font-body-font-size)",
    border: 0,
    display: "flex",
  };

  return (
    <>
      {/* TOP BAR */}
      <AppBar position="static" className={`contractor-appbar${sticky ? " contractor-appbar--sticky" : ""}`} sx={{ backgroundColor: "var(--palette-background-paper)", color: "var(--color-organization-profile-nav-text)", height: "var(--dashboard-header-height)", boxSizing: "border-box", border: dashboard ? "1px solid var(--color-dashboard-border)" : 0, borderLeft: dashboard ? 0 : undefined, borderBottom: "1px solid var(--color-dashboard-border)", borderRadius: 0, boxShadow: "none", m: 0 }}>
        <Toolbar className="contractor-toolbar" sx={{ justifyContent: 'space-between', height: "100%", minHeight: "0 !important", boxSizing: "border-box", px: { xs: 1.5, md: 2.5 } }}>
          {/* Mobile Menu Icon */}
          {showMobileNavigation && (
            <Button
              iconOnly
              border={false}
              hover={false}
              edge="start"
              color="inherit"
              className={`icon-button-atom--mobile-menu contractor-mobile-menu${drawerItems ? " contractor-mobile-menu--tablet" : ""}`}
              aria-label="Open menu"
              aria-expanded={openDrawer}
              sx={{ display: menuButtonDisplay }}
              onClick={() => {
                if (onMobileMenuClick) {
                  onMobileMenuClick();
                } else {
                  setOpenDrawer(true);
                }
              }}
            >
              <MenuIcon />
            </Button>
          )}

          {/* Logo */}
          <Box component={Link} to={homePath} aria-label="ODRA OPS home" className="contractor-wordmark" sx={{ display: { xs: "flex", md: dashboard ? "none" : "flex" }, alignItems: "center", ml: showMobileNavigation ? { xs: drawerItems ? 0 : 1, sm: 1, md: 0 } : 0, mr: "auto", textDecoration: "none" }}>
            ODRA<span>OPS</span>
          </Box>

          {dashboard && (
            <Typography sx={{ display: { xs: "none", md: "block" }, fontWeight: 700, fontSize: 20, color: "var(--color-organization-profile-nav-text)", mr: "auto" }}>
              Dashboard
            </Typography>
          )}
          <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center" }}>



            {/* Desktop Menu */}
            <Box className="contractor-desktop-menu" sx={{ display: { xs: "none", md: dashboard ? "none" : "flex" }, gap: 3 }}>
              {menuItems.map((item) => (
                  <Typography
                    key={item.label}
                    onClick={() => navigate(item.path)}
                    sx={{
                      color: "var(--color-organization-profile-nav-item-text)",
                      textDecoration: "none",
                      fontWeight: "var(--font-weight-medium)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <item.icon sx={{ mr: 1, fontSize: "var(--icon-md)", color: "var(--palette-primary-main)" }} />{item.label}

                  </Typography>
              ))}
            </Box>

            {/* Page actions portalled in by the current screen (e.g. project chat). */}
            {actionsSlotRef && <span ref={actionsSlotRef} className="contractor-navbar-actions" />}

            {/* Notifications: not available yet */}
            <Tooltip title="Notifications coming soon">
              <Button
                iconOnly
                border={false}
                hover={false}
                aria-label="Notifications (coming soon)"
                aria-disabled="true"
                className="contractor-notification-button"
              >
                <NotificationsNoneOutlinedIcon />
              </Button>
            </Tooltip>

            {/* Avatar: a profile link on desktop; on phones it opens the account menu (with a chevron). */}
            {useAccountMenu ? (
              <button
                type="button"
                className="contractor-account-button"
                onClick={(event) => setAccountMenuAnchor(event.currentTarget)}
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-controls={accountMenuOpen ? "navbar-account-menu" : undefined}
              >
                <NavbarAvatar
                  component="span"
                  avatarUrl={avatarUrl}
                  initials={avatarInitials}
                  isProfileLoading={avatarRequestLoading}
                  sx={avatarSx}
                />
                <ExpandMoreRoundedIcon className="contractor-account-chevron" aria-hidden="true" />
              </button>
            ) : (
              <NavbarAvatar
                component={Link}
                to={profilePath}
                aria-label={siteEngineer ? "Edit user profile" : "Edit organization profile"}
                avatarUrl={avatarUrl}
                initials={avatarInitials}
                isProfileLoading={avatarRequestLoading}
                sx={{ ...avatarSx, ml: 1, mr: 1.5, cursor: "pointer", "&:hover": { bgcolor: "var(--color-organization-profile-nav-avatar-hover)" }, "&:focus-visible": { outline: "var(--control-focus-outline-width) solid var(--palette-primary-main)", outlineOffset: "var(--control-focus-outline-offset)" } }}
              />
            )}

            {useAccountMenu && (
              <Menu
                id="navbar-account-menu"
                anchorEl={accountMenuAnchor}
                open={accountMenuOpen}
                onClose={closeAccountMenu}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
              >
                <MenuItem component={Link} to={profilePath} onClick={closeAccountMenu}>
                  {siteEngineer ? "My profile" : "Organization profile"}
                </MenuItem>
                <MenuItem onClick={handleLogout} disabled={loggingOut}>
                  {t("navbar.logout")}
                </MenuItem>
              </Menu>
            )}

            <Select
              size="small"
              value={i18n.language}
              onChange={(e) => i18n.changeLanguage(e.target.value)}
              MenuProps={{
                PaperProps: {
                  sx: {
                    "& .MuiMenuItem-root:hover": { backgroundColor: "var(--palette-action-hover)" },
                    "& .MuiMenuItem-root.Mui-selected": { backgroundColor: "var(--palette-action-selected)", color: "var(--palette-primary-main)" },
                    "& .MuiMenuItem-root.Mui-selected:hover": { backgroundColor: "var(--palette-action-selected)" },
                  },
                },
              }}
              sx={{
                display: { xs: "none", md: "flex" },
                ml: 1.5,
                backgroundColor: "var(--palette-background-paper)",
                borderRadius: 1,
                height: 32
              }}
            >
              <MenuItem value="en">EN</MenuItem>
              <MenuItem value="hi">हिं</MenuItem>
              <MenuItem value="or">ଓଡ଼ିଆ</MenuItem>
            </Select>
          </Box>
        </Toolbar>
      </AppBar>

      {showMobileDrawer && (
        <Drawer
          anchor="left"
          open={openDrawer}
          onClose={() => setOpenDrawer(false)}
        >
        <Box
          sx={{
            width: 260,
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            p: 2,
          }}
        >
          {/* TOP SECTION */}
          <Box>
            {/* LOGO */}
            <Box sx={{ textAlign: "start", mb: 2 }}>
              <div className="contractor-wordmark drawer-wordmark"
                onClick={() => {
                  navigate(homePath);
                  setOpenDrawer(false);
                }}
              >ODRA<span>OPS</span></div>
            </Box>

            {/* DIVIDER */}
            <Divider sx={{ mb: 2, bgcolor: "divider" }} />

            {/* MENU ITEMS */}
            <List>
              {mobileDrawerItems.map((item) => (
                  <ListItem
                    key={item.label}
                    component={Link}
                    to={item.path}
                    onClick={() => setOpenDrawer(false)}
                    sx={{
                      borderRadius: 2,
                      mb: 1,
                      cursor: "pointer",
                      color: "inherit",
                      textDecoration: "none",
                      "&:hover": {
                        backgroundColor: "action.hover",
                      },
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <ListItemText
                      primary={item.label}
                      primaryTypographyProps={{
                      fontWeight: "var(--font-weight-medium)",
                      }}
                    />

                  </ListItem>
              ))}
            </List>
          </Box>

          {/* BOTTOM SECTION */}
          <Box>
            {/* USER PROFILE */}
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                mb: 2,
              }}
            >
              <NavbarAvatar
                component={Link}
                to={siteEngineer ? "/site-engineer/profile" : "/founder/organization-profile"}
                avatarUrl={avatarUrl}
                initials={avatarInitials}
                isProfileLoading={avatarRequestLoading}
                onClick={() => {
                  setOpenDrawer(false);
                }}
                aria-label={siteEngineer ? "Edit user profile" : "Edit organization profile"}
                sx={{ bgcolor: "var(--color-organization-profile-avatar-surface)", color: "var(--palette-primary-main)", border: 0, cursor: "pointer" }}
              />

            </Box>

            {/* DIVIDER */}
            <Divider sx={{ mb: 1, bgcolor: "divider" }} />

            {/* SOCIAL BAR */}
            <Box
              sx={{
                display: "flex",
                justifyContent: "flex-start",
                gap: 2,
              }}
            >
              <SocialBar colourStyle={{ color: "var(--palette-text-primary)" }} />
            </Box>
          </Box>
        </Box>
        </Drawer>
      )}
    </>
  );
}
