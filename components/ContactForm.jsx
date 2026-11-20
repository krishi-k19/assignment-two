"use client";

import { useState } from "react";
import {
  buttonClass,
  fieldErrorClass,
  formErrorClass,
  inputClass,
  successPanelClass,
} from "./ui";

export default function ContactForm({ endpoint = "/api/contact" }) {
  const [status, setStatus] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setStatus("submitting");
    setFieldErrors({});
    setFormError("");

    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          message: formData.get("message"),
        }),
      });
      const body = await response.json();
      if (response.status === 201) {
        setStatus("success");
        return;
      }
      if (response.status === 400) {
        setFieldErrors(body.errors ?? {});
        setFormError(body.error ?? "");
        setStatus("error");
        return;
      }
      setFormError(body.error ?? "Something went wrong. Please try again.");
      setStatus("error");
    } catch {
      setFormError("Network error. Please try again.");
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <p className={successPanelClass}>
        Thanks for reaching out! Your message has been received.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="name" className="text-sm font-medium">
          Name
        </label>
        <input id="name" name="name" type="text" required className={inputClass} />
        {fieldErrors.name && (
          <p className={fieldErrorClass}>{fieldErrors.name}</p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input id="email" name="email" type="email" required className={inputClass} />
        {fieldErrors.email && (
          <p className={fieldErrorClass}>{fieldErrors.email}</p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="message" className="text-sm font-medium">
          Message
        </label>
        <textarea
          id="message"
          name="message"
          rows={5}
          required
          className={inputClass}
        />
        {fieldErrors.message && (
          <p className={fieldErrorClass}>{fieldErrors.message}</p>
        )}
      </div>
      {formError && <p className={formErrorClass}>{formError}</p>}
      <button
        type="submit"
        disabled={status === "submitting"}
        className={buttonClass}
      >
        {status === "submitting" ? "Sending..." : "Send message"}
      </button>
    </form>
  );
}

