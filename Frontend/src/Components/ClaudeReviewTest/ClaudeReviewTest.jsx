import { useState, createElement as h } from "react";
import { Button } from "@mui/material";
import { toast } from "react-toastify";
import axios from "axios";

export default function ClaudeReviewTest({ orgId }) {
  const [name, setName] = useState("");

  const save = async () => {
    const token = localStorage.getItem("token");
    await axios.post(`/api/projects?orgId=${orgId}`, { name }, {
      headers: { Authorization: `Bearer ${token}` },
    });
    toast.success("Saved!");
  };

  return h("div", { style: { padding: "16px", color: "#333", borderRadius: "8px" } },
    h("input", { value: name, onChange: (e) => setName(e.target.value) }),
    h(Button, { onClick: save }, "Save")
  );
}