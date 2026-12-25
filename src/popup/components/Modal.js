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
    const isNextFocus = e.key === "Tab" && !e.shiftKey;
    const isPrevFocus = e.key === "Tab" && e.shiftKey;
    if (!isNextFocus && !isPrevFocus) return;

    const focusElements = Array.from(this.modalElement.current.querySelectorAll(focusable));
    const firstElement = focusElements[0];
    const lastElement = focusElements[focusElements.length - 1];

    if (
      isNextFocus &&
      (!focusElements.includes(document.activeElement) || document.activeElement === lastElement)
    ) {
      e.preventDefault();
      firstElement.focus();
    } else if (
      isPrevFocus &&
      (!focusElements.includes(document.activeElement) || document.activeElement === firstElement)
    ) {
      e.preventDefault();
      lastElement.focus();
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
