// Opens an achievement image or PDF in the viewer dialog on the Achievements page.
(function () {
  var box = document.getElementById("achievementViewer");
  var img = document.getElementById("viewerImage");
  var pdf = document.getElementById("viewerPdf");
  var title = document.getElementById("viewerTitle");

  function reset() {
    img.hidden = true;
    img.removeAttribute("src");
    img.alt = "";
    pdf.hidden = true;
    pdf.removeAttribute("src");
  }
  document.querySelectorAll("[data-viewer]").forEach(function (el) {
    el.addEventListener("click", function () {
      reset();
      title.textContent = el.dataset.title;
      if (el.dataset.kind === "pdf") {
        pdf.src = el.dataset.file;
        pdf.title = el.dataset.title;
        pdf.hidden = false;
      } else {
        img.src = el.dataset.file;
        img.alt = el.dataset.title;
        img.hidden = false;
      }
      box.showModal();
    });
  });
  document.getElementById("viewerClose").addEventListener("click", function () {
    box.close();
  });
  box.addEventListener("click", function (e) {
    if (e.target === box) box.close();
  });
  box.addEventListener("close", function () {
    reset();
    title.textContent = "";
  });
})();
