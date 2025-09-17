document.addEventListener('DOMContentLoaded', function() {
    const menu = document.querySelector('.nav-menu');
    const menuButton = document.querySelector('.menu-icon');
    const menuIcon = document.querySelector('.menu-icon');

    menuButton.addEventListener('click', mobileMenu);

    function mobileMenu() {
        menuIcon.classList.toggle('active');
        menu.classList.toggle('active');
    }

    const navLink = document.querySelectorAll('.nav-link');

    navLink.forEach(n => n.addEventListener('click', closeMenu));

    function closeMenu() {
        menuIcon.classList.remove('active');
        menu.classList.remove('active');
    }
});
/* scripts.js */
document.addEventListener('DOMContentLoaded', function () {
    const menuIcon = document.getElementById('mobile-menu');
    const navMenu = document.querySelector('.nav-menu');

    menuIcon.addEventListener('click', function () {
        navMenu.classList.toggle('active');
    });
});
// JavaScript for opening and closing the image modal
function openModal(imageUrl) {
    var modal = document.getElementById("imageModal");
    var modalImg = document.getElementById("modalImage");
    modal.style.display = "block";
    modalImg.src = imageUrl;
}

// Function to close the modal
function closeModal() {
    var modal = document.getElementById("imageModal");
    modal.style.display = "none";
}
