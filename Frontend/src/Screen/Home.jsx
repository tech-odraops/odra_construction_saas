import { Link } from "react-router-dom";
import Button from "../Components/atoms/Button/Button";
import { Icon } from "../Components/atoms/Icon/Icon";
import heroSketch from "../assets/landing-hero-sketch.jpg";
import "./Home.css";

const highlights = [
  { title: "Projects and tasks", description: "Assign work and follow progress on every site.", icon: "tower-crane" },
  { title: "Site team and attendance", description: "Workers, attendance and daily reports in one place.", icon: "worker" },
  { title: "Materials and purchasing", description: "Indents, purchase orders and stock, all tracked.", icon: "open-parcel" },
];

export default function Home() {
  return (
    <div className="landing-page">
      <header className="landing-header">
        <Link to="/" className="landing-wordmark" aria-label="Odra Ops home">
          <span>ODRA</span>
          <span className="landing-wordmark-accent">OPS</span>
        </Link>
        <Button component={Link} to="/Login" variant="contained" size="compact">
          Login
        </Button>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow">Site workspace</span>
            <h1 id="landing-title" className="landing-headline">
              Every site.
              <span className="landing-headline-accent">One clear view.</span>
            </h1>
            <p className="landing-lead">
              Plan work, track progress, manage materials and keep your site teams in sync, from the office or from the site.
            </p>
            <div className="landing-hero-actions">
              <Button component={Link} to="/Login" variant="contained" size="wide" className="landing-hero-login">
                Login to your account
              </Button>
              <p className="landing-hero-note">Accounts are created by your company admin.</p>
            </div>
          </div>
          <div
            className="landing-hero-sketch"
            style={{ "--landing-hero-image": `url("${heroSketch}")` }}
            aria-hidden="true"
          />
        </section>

        <section className="landing-highlights" aria-label="What you can do">
          {highlights.map(({ title, description, icon }) => (
            <div className="landing-highlight" key={title}>
              <span className="landing-highlight-icon">
                <Icon variant={icon} size="lg" gradient="primary" />
              </span>
              <div>
                <h2 className="landing-highlight-title">{title}</h2>
                <p className="landing-highlight-text">{description}</p>
              </div>
            </div>
          ))}
        </section>
      </main>

      <footer className="landing-footer">
        <p>© 2026 PBM Intel. All rights reserved.</p>
      </footer>
    </div>
  );
}
