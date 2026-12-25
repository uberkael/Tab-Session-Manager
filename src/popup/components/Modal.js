import React, { Component } from "react";
import browser from "webextension-polyfill";
import PlusIcon from "../icons/plus.svg";
import "../styles/Modal.scss";

const focusable = "input:not([disabled]), button:not([disabled]), a[href]";

export default class Modal extends Component {
  modalElement = React.createRef();

  focusModal = () => {
    this.focusTimer = setTimeout(() => {
      const modal = this.modalElement.current;
      if (modal.contains(document.activeElement)) return;
      const focusElementInContent = modal.querySelector(".modalContent").querySelector(focusable);
      const closeButton = modal.querySelector(".closeModalButton");
      (focusElementInContent || closeButton).focus();
    }, 100);
  };

  handleKeyDown = e => {
    if (e.key === "Escape") {
      e.stopPropagation();
      this.props.closeModal();
      return;
    }
    if (e.key !== "Tab") return;
    const elements = Array.from(this.modalElement.current.querySelectorAll(focusable));
    const first = elements[0];
    const last = elements[elements.length - 1];
    const boundary = e.shiftKey ? first : last;
    if (document.activeElement === boundary || !elements.includes(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };

  stopPropagation = e => {
    e.stopPropagation();
  };

  componentDidUpdate(prevProps) {
    if (prevProps.modal.isOpen === this.props.modal.isOpen) return;
    if (this.props.modal.isOpen) this.focusModal();
    else clearTimeout(this.focusTimer);
  }

  componentWillUnmount() {
    clearTimeout(this.focusTimer);
  }

  render() {
    const { modal, closeModal } = this.props;
    return (
      <div
        id="modalBackground"
        className={modal.isOpen ? "isOpen" : "isClose"}
        onClick={closeModal}
      >
        <div
          id="modal"
          ref={this.modalElement}
          role="dialog"
          aria-modal={modal.isOpen}
          aria-labelledby="modalTitle"
          onKeyDown={this.handleKeyDown}
          onClick={this.stopPropagation}
        >
          <div className="modalHeader">
            <div className="modalTitle" id="modalTitle">
              {modal.title}
            </div>
            <button
              className="closeModalButton"
              title={browser.i18n.getMessage("closeLabel")}
              onClick={closeModal}
              autoFocus
            >
              <PlusIcon />
            </button>
          </div>
          <hr />
          <div className="modalContent">{modal.content}</div>
        </div>
      </div>
    );
  }
}
