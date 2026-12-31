import React, { useEffect } from "react";
import "../styles/bootstrap.used.css";
import {
  BrowserRouter as Router,
  useLocation,
} from "react-router-dom";
import withRouter from "../hooks/withRouter";
import AppRoutes from "./routes";
import Headermain from "../header";
import PixelTrail from "../components/PixelTrail";
import { PaperField } from "../components/paper";
import "./App.css";

function _ScrollToTop(props) {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return props.children;
}
const ScrollToTop = withRouter(_ScrollToTop);

// The light pages share one fixed ASCII background. Home has its map and
// Research its own dark field, so they go without.
const FIELD_ROUTES = /^\/(about|news|portfolio|publications|p\/)/;
function PageField() {
  const { pathname } = useLocation();
  return FIELD_ROUTES.test(pathname) ? <PaperField /> : null;
}

export default function App() {
  return (
    <Router basename={process.env.PUBLIC_URL}>
      <PixelTrail 
        tileSize={30} 
        delay={0}
        trailColor="#000000" 
        backgroundColor="transparent" 
        transition={{ duration: 0.3 }} 
      />
      <PageField />
      <ScrollToTop>
        <Headermain />
        <AppRoutes />
      </ScrollToTop>
    </Router>
  );
}
