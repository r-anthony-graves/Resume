// achievements.js
document.addEventListener('DOMContentLoaded', function() {
    const modal = document.getElementById('imageModal');
    const modalImage = document.getElementById('modalImage');

    window.openModal = function(imageUrl) {
        modal.classList.remove('hidden');
        modalImage.src = imageUrl;
        document.body.style.overflow = 'hidden';

        // Add animation class
        setTimeout(() => {
            modal.classList.add('active');
        }, 10);
    }

    window.closeModal = function() {
        modal.classList.remove('active');

        // Wait for animation to complete before hiding
        setTimeout(() => {
            modal.classList.add('hidden');
            modalImage.src = '';
            document.body.style.overflow = '';
        }, 300);
    }

    // Close modal on background click
    modal.addEventListener('click', function(e) {
        if (e.target === modal) {
            closeModal();
        }
    });

    // Close modal on escape key
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
            closeModal();
        }
    });
});