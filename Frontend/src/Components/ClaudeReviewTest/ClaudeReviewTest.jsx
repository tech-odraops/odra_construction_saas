import { useState } from "react";
import Button from "../atoms/Button/Button";
import Input from "../atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import "./ClaudeReviewTest.css";

export default function ClaudeReviewTest() {
  const { showPopup } = usePopup();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const isEmpty = !title.trim() || !description.trim();

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSaving || isEmpty) return;

    setIsSaving(true);
    try {
      // The organization is derived from the authenticated session on the backend.
      await axiosInstance.post("/projects", {
        title: title.trim(),
        description: description.trim(),
      });
      showPopup({
        title: "Saved",
        message: "The project was created.",
        variant: "success",
      });
      setTitle("");
      setDescription("");
    } catch (error) {
      showPopup({
        title: "Could not save",
        message: error?.response?.data?.message || "The project could not be created.",
        variant: "error",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form className="claude-review-test" onSubmit={handleSubmit}>
      <Input
        id="claude-review-test-title"
        label="Project title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        disabled={isSaving}
        required
      />
      <Input
        id="claude-review-test-description"
        label="Description"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        disabled={isSaving}
        required
      />
      <Button
        type="submit"
        variant="contained"
        state={isSaving ? "running" : undefined}
        disabled={isSaving || isEmpty}
      >
        Save
      </Button>
    </form>
  );
}
